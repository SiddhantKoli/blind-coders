/**
 * Compare files by voice — pure TypeScript, no VS Code dependency.
 *
 * A line diff (common prefix/suffix trimmed, then an LCS table over
 * the differing middle) turned into hunks a blind user can walk:
 * "compare this file with clipboard" speaks identical-or-how-many-
 * lines-differ with a capped hunk summary and the first differing
 * lines; "next difference" jumps to a hunk and speaks both sides,
 * capped. The handler in compareHandlers.ts owns the editor and
 * clipboard work; everything spoken lives here so it is unit-tested.
 *
 * Safety: spoken lines pass through redactSecrets, so a credential
 * shape on either side (above all in clipboard content, which is
 * never stored or logged — the handler re-reads it per step) is
 * never read aloud. Secret files are refused by the handler via
 * isSecretPath before any content is read. Huge middles are capped
 * and the result says so (partial), so a giant file can never hang
 * the diff: the LCS table is at most MAX_COMPARE_MIDDLE_LINES².
 */

import { redactSecrets } from './redact';

export type CompareLanguage = 'en' | 'hi';

/** Lines of differing middle fed to the LCS table, per side. */
export const MAX_COMPARE_MIDDLE_LINES = 1500;
/** Hunks described in the spoken summary before "and N more". */
export const MAX_SUMMARY_HUNKS = 3;
/** Lines spoken per side in one difference step. */
export const MAX_STEP_LINES_PER_SIDE = 3;
/** Characters spoken from one differing line. */
export const MAX_SPOKEN_LINE_CHARS = 120;

export interface CompareHunk {
  /** 1-based line in side A where the hunk starts. For a pure
   * insertion (no A lines) this is the A line the new lines sit
   * before, which may be one past the last line. */
  aStart: number;
  /** Lines only in A (the current file). */
  aLines: string[];
  /** 1-based line in side B where the hunk starts. */
  bStart: number;
  /** Lines only in B (clipboard / the other open file). */
  bLines: string[];
}

export interface CompareResult {
  identical: boolean;
  aLineCount: number;
  bLineCount: number;
  hunks: CompareHunk[];
  /** Lines only in A, across all hunks. */
  aOnlyLines: number;
  /** Lines only in B, across all hunks. */
  bOnlyLines: number;
  /** Headline count: per hunk the larger side, summed — a one-line
   * change counts 1, two added lines count 2. */
  differingLines: number;
  /** True when the differing middle was capped: counts and hunks
   * cover only the compared part and the answer must say so. */
  partial: boolean;
}

/** Split text into lines; a trailing newline adds no line, and
 * CRLF/CR endings compare equal to LF (line endings are the file
 * format feature's job, not a content difference). */
export function compareLines(text: string): string[] {
  if (text === '') {
    return [];
  }
  const lines = text.split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/** NUL bytes mean binary content; never diff or speak it. */
export function looksBinary(text: string): boolean {
  return text.includes('\0');
}

/**
 * Line diff of A (current file) against B (clipboard / other file).
 * Common prefix and suffix are trimmed first, so identical huge
 * files and one-line changes in huge files stay instant; only the
 * differing middle reaches the LCS table, capped per side with
 * `partial` announced when the cap bites.
 */
export function diffLines(aText: string, bText: string): CompareResult {
  const a = compareLines(aText);
  const b = compareLines(bText);
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const aMidFull = a.slice(prefix, a.length - suffix);
  const bMidFull = b.slice(prefix, b.length - suffix);
  const partial =
    aMidFull.length > MAX_COMPARE_MIDDLE_LINES ||
    bMidFull.length > MAX_COMPARE_MIDDLE_LINES;
  const aMid = aMidFull.slice(0, MAX_COMPARE_MIDDLE_LINES);
  const bMid = bMidFull.slice(0, MAX_COMPARE_MIDDLE_LINES);

  const hunks = lcsHunks(aMid, bMid, prefix);
  const aOnlyLines = hunks.reduce((n, h) => n + h.aLines.length, 0);
  const bOnlyLines = hunks.reduce((n, h) => n + h.bLines.length, 0);
  return {
    identical: hunks.length === 0 && !partial,
    aLineCount: a.length,
    bLineCount: b.length,
    hunks,
    aOnlyLines,
    bOnlyLines,
    differingLines: hunks.reduce(
      (n, h) => n + Math.max(h.aLines.length, h.bLines.length),
      0,
    ),
    partial,
  };
}

/** LCS backtrack over the middle, grouped into hunks. `offset` is
 * the shared prefix length, so starts are real 1-based line numbers. */
function lcsHunks(a: string[], b: string[], offset: number): CompareHunk[] {
  const n = a.length;
  const m = b.length;
  // dp[i][j] = LCS length of a[i..] and b[j..], filled back to front.
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * width + j] =
        a[i] === b[j]
          ? dp[(i + 1) * width + j + 1] + 1
          : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }
  const hunks: CompareHunk[] = [];
  let current: CompareHunk | undefined;
  const open = (i: number, j: number): CompareHunk => {
    if (!current) {
      current = {
        aStart: offset + i + 1,
        aLines: [],
        bStart: offset + j + 1,
        bLines: [],
      };
      hunks.push(current);
    }
    return current;
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      current = undefined;
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      open(i, j).aLines.push(a[i]);
      i += 1;
    } else {
      open(i, j).bLines.push(b[j]);
      j += 1;
    }
  }
  while (i < n) {
    open(i, j).aLines.push(a[i]);
    i += 1;
  }
  while (j < m) {
    open(i, j).bLines.push(b[j]);
    j += 1;
  }
  return hunks;
}

export interface CompareLabels {
  /** Spoken name of side A, e.g. "auth.js" or "this file". */
  a: string;
  /** Spoken name of side B, e.g. "the clipboard" or "login.js". */
  b: string;
}

/** One differing line, safe to speak: redacted, capped, blanks named. */
export function spokenCompareLine(
  line: string,
  language: CompareLanguage = 'en',
): string {
  const trimmed = line.trim();
  if (trimmed === '') {
    return language === 'hi' ? '(खाली लाइन)' : '(blank line)';
  }
  const safe = redactSecrets(trimmed, []);
  return safe.length > MAX_SPOKEN_LINE_CHARS
    ? `${safe.slice(0, MAX_SPOKEN_LINE_CHARS)}…`
    : safe;
}

function spokenLines(
  lines: string[],
  cap: number,
  language: CompareLanguage,
): string {
  const shown = lines
    .slice(0, cap)
    .map((line) => spokenCompareLine(line, language))
    .join('; ');
  if (lines.length <= cap) {
    return shown;
  }
  const more = lines.length - cap;
  return language === 'hi'
    ? `${shown}; और ${more} लाइनें`
    : `${shown}; and ${more} more ${more === 1 ? 'line' : 'lines'}`;
}

function hunkKind(hunk: CompareHunk): 'added' | 'removed' | 'changed' {
  if (hunk.aLines.length === 0) {
    return 'added';
  }
  if (hunk.bLines.length === 0) {
    return 'removed';
  }
  return 'changed';
}

/** "at line 5, 1 line changed" / "at line 9, 2 lines only in X". */
function describeHunk(
  hunk: CompareHunk,
  labels: CompareLabels,
  language: CompareLanguage,
): string {
  const kind = hunkKind(hunk);
  if (language === 'hi') {
    if (kind === 'added') {
      return `लाइन ${hunk.aStart} पर ${labels.b} में ${hunk.bLines.length} अतिरिक्त लाइनें`;
    }
    if (kind === 'removed') {
      return `लाइन ${hunk.aStart} पर ${labels.a} में ${hunk.aLines.length} अतिरिक्त लाइनें`;
    }
    return `लाइन ${hunk.aStart} पर ${Math.max(hunk.aLines.length, hunk.bLines.length)} लाइनें बदलीं`;
  }
  if (kind === 'added') {
    return `at line ${hunk.aStart}, ${hunk.bLines.length} ${hunk.bLines.length === 1 ? 'line' : 'lines'} only in ${labels.b}`;
  }
  if (kind === 'removed') {
    return `at line ${hunk.aStart}, ${hunk.aLines.length} ${hunk.aLines.length === 1 ? 'line' : 'lines'} only in ${labels.a}`;
  }
  const count = Math.max(hunk.aLines.length, hunk.bLines.length);
  return `at line ${hunk.aStart}, ${count} ${count === 1 ? 'line' : 'lines'} changed`;
}

/**
 * The compare answer: identical, or how many lines differ, where
 * (capped hunk summary), and the first differing lines from both
 * sides. Partial comparisons say so plainly.
 */
export function formatCompareSummary(
  result: CompareResult,
  labels: CompareLabels,
  language: CompareLanguage = 'en',
): string {
  const partialNote = result.partial
    ? language === 'hi'
      ? ` फ़ाइल बहुत बड़ी है, इसलिए सिर्फ़ पहले ${MAX_COMPARE_MIDDLE_LINES} बदले हुए लाइन-हिस्से की तुलना हुई — यह आंशिक है।`
      : ` The files are huge, so only the first ${MAX_COMPARE_MIDDLE_LINES} differing lines on each side were compared — this is partial.`
    : '';
  if (result.identical) {
    return language === 'hi'
      ? `${labels.a} और ${labels.b} बिल्कुल एक जैसे हैं, ${result.aLineCount} लाइनें।${partialNote}`
      : `${labels.a} and ${labels.b} are identical, ${result.aLineCount} ${result.aLineCount === 1 ? 'line' : 'lines'}.${partialNote}`;
  }
  const places = result.hunks.length;
  const head =
    language === 'hi'
      ? `${labels.a} और ${labels.b} में ${result.differingLines} लाइनें अलग हैं, ${places} जगहों पर: ${result.aOnlyLines} सिर्फ़ ${labels.a} में, ${result.bOnlyLines} सिर्फ़ ${labels.b} में।`
      : `${labels.a} and ${labels.b} differ in ${result.differingLines} ${result.differingLines === 1 ? 'line' : 'lines'}, in ${places} ${places === 1 ? 'place' : 'places'}: ${result.aOnlyLines} only in ${labels.a}, ${result.bOnlyLines} only in ${labels.b}.`;
  const described = result.hunks
    .slice(0, MAX_SUMMARY_HUNKS)
    .map((hunk) => describeHunk(hunk, labels, language))
    .join('; ');
  const morePlaces =
    places > MAX_SUMMARY_HUNKS
      ? language === 'hi'
        ? `; और ${places - MAX_SUMMARY_HUNKS} जगहें`
        : `; and ${places - MAX_SUMMARY_HUNKS} more ${places - MAX_SUMMARY_HUNKS === 1 ? 'place' : 'places'}`
      : '';
  const first = result.hunks[0];
  const firstLines =
    language === 'hi'
      ? ` पहला अंतर लाइन ${first.aStart} पर: ${labels.a} में ${first.aLines.length ? spokenLines(first.aLines, 2, language) : 'कुछ नहीं'}; ${labels.b} में ${first.bLines.length ? spokenLines(first.bLines, 2, language) : 'कुछ नहीं'}।`
      : ` First difference at line ${first.aStart}: in ${labels.a}: ${first.aLines.length ? spokenLines(first.aLines, 2, language) : 'nothing'}; in ${labels.b}: ${first.bLines.length ? spokenLines(first.bLines, 2, language) : 'nothing'}.`;
  const walk =
    places > 1
      ? language === 'hi'
        ? ' अगला अंतर कहकर एक-एक करके सुनो।'
        : ' Say next difference to walk through them.'
      : '';
  return `${head} ${described}${morePlaces}.${firstLines}${walk}${partialNote}`;
}

/** One difference step: position, line, both sides capped. */
export function formatDifferenceStep(
  result: CompareResult,
  index: number,
  labels: CompareLabels,
  language: CompareLanguage = 'en',
  wrapped = false,
  direction: 'next' | 'previous' = 'next',
): string {
  const hunk = result.hunks[index];
  const total = result.hunks.length;
  const wrapNote = wrapped
    ? language === 'hi'
      ? direction === 'next'
        ? ' शुरुआत पर वापस आ गए।'
        : ' आखिरी अंतर पर वापस आ गए।'
      : direction === 'next'
        ? ' Wrapped back to the start.'
        : ' Wrapped to the last difference.'
    : '';
  if (language === 'hi') {
    return (
      `अंतर ${total} में से ${index + 1}, लाइन ${hunk.aStart}। ` +
      `${labels.a} में: ${hunk.aLines.length ? spokenLines(hunk.aLines, MAX_STEP_LINES_PER_SIDE, language) : 'कुछ नहीं'}। ` +
      `${labels.b} में: ${hunk.bLines.length ? spokenLines(hunk.bLines, MAX_STEP_LINES_PER_SIDE, language) : 'कुछ नहीं'}।${wrapNote}`
    );
  }
  return (
    `Difference ${index + 1} of ${total}, line ${hunk.aStart}. ` +
    `In ${labels.a}: ${hunk.aLines.length ? spokenLines(hunk.aLines, MAX_STEP_LINES_PER_SIDE, language) : 'nothing'}. ` +
    `In ${labels.b}: ${hunk.bLines.length ? spokenLines(hunk.bLines, MAX_STEP_LINES_PER_SIDE, language) : 'nothing'}.${wrapNote}`
  );
}

/**
 * Which hunk "next/previous difference" lands on, from the cursor
 * line alone (no stored position to go stale): next is the first
 * hunk starting below the cursor, previous the last starting above
 * it — landing exactly on a hunk start makes next move past it and
 * previous return to it from inside. Wraps, and says so.
 */
export function stepDifferenceIndex(
  hunks: CompareHunk[],
  cursorLine: number,
  direction: 'next' | 'previous',
): { index: number; wrapped: boolean } | undefined {
  if (hunks.length === 0) {
    return undefined;
  }
  if (direction === 'next') {
    const index = hunks.findIndex((hunk) => hunk.aStart > cursorLine);
    return index >= 0
      ? { index, wrapped: false }
      : { index: 0, wrapped: hunks.length > 1 || hunks[0].aStart <= cursorLine };
  }
  for (let index = hunks.length - 1; index >= 0; index -= 1) {
    if (hunks[index].aStart < cursorLine) {
      return { index, wrapped: false };
    }
  }
  return { index: hunks.length - 1, wrapped: true };
}

export interface OpenFileCandidate {
  /** Basename as spoken, e.g. "auth.js". */
  label: string;
  /** Path label for disambiguation, e.g. "src/auth.js". */
  pathLabel: string;
}

export type OpenFileMatch =
  | { kind: 'one'; index: number }
  | { kind: 'ambiguous'; labels: string[] }
  | { kind: 'none' };

function normalizeCompareName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[\"']|[\"']$/g, '')
    .replace(/\s+(?:dot|point)\s+/g, '.')
    .replace(/\s+underscore\s+/g, '_')
    .replace(/\s+(?:dash|hyphen)\s+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+\./g, '.')
    .replace(/\.-+/g, '.');
}

function stemOf(label: string): string {
  const dot = label.lastIndexOf('.');
  return dot > 0 ? label.slice(0, dot) : label;
}

/**
 * Resolve "compare with auth" among open editors: exact basename,
 * then exact stem ("auth" → auth.js), then a unique substring of
 * the basename or path. A tie at the best tier is ambiguous and
 * the tied path labels are named back; no match is named back too
 * (the handler speaks both).
 */
export function resolveOpenFileMatch(
  spokenName: string,
  candidates: OpenFileCandidate[],
): OpenFileMatch {
  const wanted = normalizeCompareName(spokenName);
  if (!wanted || candidates.length === 0) {
    return { kind: 'none' };
  }
  const tiers: Array<(candidate: OpenFileCandidate) => boolean> = [
    (c) => c.label.toLowerCase() === wanted,
    (c) => stemOf(c.label.toLowerCase()) === wanted,
    (c) =>
      c.label.toLowerCase().includes(wanted) ||
      c.pathLabel.toLowerCase().includes(wanted),
  ];
  for (const tier of tiers) {
    const hits = candidates
      .map((candidate, index) => ({ candidate, index }))
      .filter(({ candidate }) => tier(candidate));
    if (hits.length === 1) {
      return { kind: 'one', index: hits[0].index };
    }
    if (hits.length > 1) {
      return {
        kind: 'ambiguous',
        labels: hits.map(({ candidate }) => candidate.pathLabel),
      };
    }
  }
  return { kind: 'none' };
}

/** Refusals and empty states, spoken in the language asked. */
export function formatCompareNoEditor(language: CompareLanguage): string {
  return language === 'hi'
    ? 'पहले कोई फ़ाइल खोलो, फिर तुलना करो।'
    : 'Open a file first, then compare it.';
}

export function formatCompareSecret(
  fileName: string,
  language: CompareLanguage,
): string {
  return language === 'hi'
    ? `${fileName} एक सीक्रेट फ़ाइल लगती है, इसलिए मैं उसकी तुलना नहीं करूँगा या उसे बोलकर नहीं सुनाऊँगा।`
    : `${fileName} looks like a secret file, so I will not compare it or read it aloud.`;
}

export function formatCompareClipboardEmpty(
  language: CompareLanguage,
): string {
  return language === 'hi'
    ? 'क्लिपबोर्ड खाली है, तुलना के लिए कुछ नहीं है। पहले कुछ कॉपी करो।'
    : 'The clipboard is empty, so there is nothing to compare with. Copy something first.';
}

export function formatCompareBinary(
  label: string,
  language: CompareLanguage,
): string {
  return language === 'hi'
    ? `${label} बाइनरी लगता है, इसलिए मैं उसकी लाइन-दर-लाइन तुलना नहीं कर सकता।`
    : `${label} looks binary, so I cannot compare it line by line.`;
}

export function formatCompareNoMatch(
  spokenName: string,
  openLabels: string[],
  language: CompareLanguage,
): string {
  const open = openLabels.slice(0, 8).join(', ');
  if (language === 'hi') {
    return open
      ? `खुली फ़ाइलों में ${spokenName} नाम की कोई फ़ाइल नहीं है। खुली फ़ाइलें: ${open}।`
      : `खुली फ़ाइलों में ${spokenName} नाम की कोई फ़ाइल नहीं है, और कोई दूसरी फ़ाइल खुली भी नहीं है।`;
  }
  return open
    ? `No open file matches ${spokenName}. Open files: ${open}.`
    : `No open file matches ${spokenName}, and no other file is open.`;
}

export function formatCompareAmbiguous(
  spokenName: string,
  labels: string[],
  language: CompareLanguage,
): string {
  const listed = labels.slice(0, 6).join(', ');
  return language === 'hi'
    ? `${spokenName} से कई खुली फ़ाइलें मिलती हैं: ${listed}। पूरा नाम कहो, जैसे एक्सटेंशन के साथ।`
    : `${spokenName} matches more than one open file: ${listed}. Say the full name, with its extension.`;
}

export function formatCompareSameFile(
  fileName: string,
  language: CompareLanguage,
): string {
  return language === 'hi'
    ? `${fileName} यही फ़ाइल है। किसी दूसरी खुली फ़ाइल या क्लिपबोर्ड से तुलना करो।`
    : `${fileName} is this file. Compare with another open file, or with the clipboard.`;
}

export function formatNoComparisonYet(language: CompareLanguage): string {
  return language === 'hi'
    ? 'अभी कोई तुलना नहीं हुई है। पहले कहो: इस फ़ाइल की क्लिपबोर्ड से तुलना करो, या किसी खुली फ़ाइल का नाम लो।'
    : 'No comparison yet. First say compare this file with clipboard, or compare with an open file name.';
}

export function formatComparisonGone(
  language: CompareLanguage,
  reason: 'file-closed' | 'different-file' | 'now-identical',
): string {
  if (language === 'hi') {
    if (reason === 'file-closed') {
      return 'वह दूसरी फ़ाइल अब खुली नहीं है। फिर से तुलना करो।';
    }
    if (reason === 'different-file') {
      return 'तुलना किसी दूसरी फ़ाइल की थी। इस फ़ाइल के लिए फिर से तुलना करो।';
    }
    return 'अब कोई अंतर नहीं बचा है — दोनों एक जैसे हैं।';
  }
  if (reason === 'file-closed') {
    return 'That other file is no longer open. Compare again.';
  }
  if (reason === 'different-file') {
    return 'The comparison was for a different file. Compare this file again.';
  }
  return 'No differences left — the two are identical now.';
}
