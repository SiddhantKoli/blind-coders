/**
 * Code folding by voice — pure helpers (loop 12, FEATURE Z).
 *
 * VS Code can fold and unfold (editor.fold / editor.unfold /
 * editor.foldAll / editor.unfoldAll) and a language can report its
 * foldable ranges (vscode.executeFoldingRangeProvider), but the API
 * offers no way to ask which regions are folded right now. A blind
 * user folding by voice therefore needs the extension to remember
 * what it folded, or "what is folded?" could only guess. FoldTracker
 * is that memory: every region this extension folds is recorded with
 * its header line, unfolding removes it, and a list request prunes
 * entries whose header no longer sits where it was folded (the file
 * was edited around it) instead of reciting stale lines. Regions
 * folded by mouse or keyboard shortcut are not in the tracker; the
 * spoken list says "folded by voice" so the claim stays honest, and
 * "unfold all" always clears everything regardless.
 *
 * When no folding-range provider answers (plain text, an unsupported
 * language), scanFoldableRegions is the fallback: brace pairs that
 * ignore braces in strings/comments, indentation blocks for
 * Python-style code, and #region markers — the same scans the
 * selection handlers already trust, so a spoken span is never a
 * silent guess.
 */

import {
  functionNameOnLine,
  stripStringsAndComments,
} from './selectEditPure';

export type FoldScope = 'function' | 'block' | 'all' | 'here';
export type FoldLanguage = 'en' | 'hi';

/**
 * One foldable region. Lines are 0-based and inclusive, matching
 * vscode.FoldingRange: folding hides lines start+1 … end and leaves
 * the header line (start) visible.
 */
export interface FoldRegion {
  start: number;
  end: number;
  /** Spoken name: "function login", or the cleaned header line. */
  label?: string;
}

/** Lines a fold of this region hides (the header stays visible). */
export function hiddenLineCount(region: FoldRegion): number {
  return Math.max(0, region.end - region.start);
}

/** A region can fold only when it hides at least one line. */
export function isFoldable(region: FoldRegion): boolean {
  return (
    Number.isInteger(region.start) &&
    Number.isInteger(region.end) &&
    region.start >= 0 &&
    region.end > region.start
  );
}

/**
 * Spoken label for a header line: a declared function is named as
 * one ("function login"); anything else is the line itself, trimmed,
 * without its trailing brace/colon, capped so one long signature
 * cannot eat the whole utterance. A blank header says so.
 */
export function foldLabelForHeader(text: string): string {
  const name = functionNameOnLine(text);
  if (name) {
    return `function ${name}`;
  }
  const cleaned = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s*\{\s*$/, '')
    .replace(/\s*:\s*$/, '')
    .trim();
  if (!cleaned) {
    return 'an unnamed region';
  }
  return cleaned.length > 60 ? `${cleaned.slice(0, 59).trimEnd()}…` : cleaned;
}

/**
 * Clean a provider/scan result: drop un-foldable and duplicate
 * ranges (several ranges can share a header line — `if { if {` — and
 * folding that line folds the outermost, so the largest end wins),
 * sort by header line, and label each region from its header when
 * the document lines are known.
 */
export function normalizeFoldRegions(
  regions: FoldRegion[],
  lines?: string[],
): FoldRegion[] {
  const byStart = new Map<number, FoldRegion>();
  for (const region of regions) {
    if (!isFoldable(region)) {
      continue;
    }
    if (lines && region.end >= lines.length) {
      continue;
    }
    const existing = byStart.get(region.start);
    if (!existing || region.end > existing.end) {
      byStart.set(region.start, { ...region });
    }
  }
  const sorted = [...byStart.values()].sort((a, b) => a.start - b.start);
  if (lines) {
    for (const region of sorted) {
      region.label = region.label ?? foldLabelForHeader(lines[region.start] ?? '');
    }
  }
  return sorted;
}

/** The smallest region containing `line` — what "fold here" folds. */
export function innermostFoldRegion(
  regions: FoldRegion[],
  line: number,
): FoldRegion | undefined {
  let best: FoldRegion | undefined;
  for (const region of regions) {
    if (region.start <= line && line <= region.end) {
      if (!best || region.end - region.start < best.end - best.start) {
        best = region;
      }
    }
  }
  return best;
}

/** The region whose header is exactly `line`, if one starts there. */
export function foldRegionStartingAt(
  regions: FoldRegion[],
  line: number,
): FoldRegion | undefined {
  return regions.find((region) => region.start === line);
}

const REGION_START = /#\s*region\b\s*(.*)$/i;
const REGION_END = /#\s*endregion\b/i;

function indentWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (ch === ' ') {
      width += 1;
    } else if (ch === '\t') {
      width += 4;
    } else {
      break;
    }
  }
  return width;
}

/**
 * Fallback foldable ranges from the text alone: #region markers,
 * brace pairs (strings/comments blanked first), and indentation
 * blocks headed by a line ending in `:`. One-line bodies never
 * appear — there is nothing to hide.
 */
export function scanFoldableRegions(lines: string[]): FoldRegion[] {
  const regions: FoldRegion[] = [];

  // #region … #endregion markers (VS Code's own convention).
  const regionStack: { start: number; name: string }[] = [];
  lines.forEach((text, index) => {
    const start = REGION_START.exec(text);
    if (start && !REGION_END.test(text)) {
      regionStack.push({ start: index, name: start[1].trim() });
      return;
    }
    if (REGION_END.test(text)) {
      const open = regionStack.pop();
      if (open && index > open.start) {
        regions.push({
          start: open.start,
          end: index,
          label: open.name ? `region ${open.name}` : undefined,
        });
      }
    }
  });

  // Brace pairs.
  const stripped = stripStringsAndComments(lines);
  const braceStack: number[] = [];
  stripped.forEach((text, index) => {
    for (const ch of text) {
      if (ch === '{') {
        braceStack.push(index);
      } else if (ch === '}') {
        const open = braceStack.pop();
        if (open !== undefined && index > open) {
          regions.push({ start: open, end: index });
        }
      }
    }
  });

  // Indentation blocks: a header ending in ':' whose next non-blank
  // line is indented deeper; the block runs to the last deeper line.
  for (let i = 0; i < lines.length; i++) {
    const header = lines[i];
    if (!header.trimEnd().endsWith(':') || !header.trim()) {
      continue;
    }
    const headerIndent = indentWidth(header);
    let end = i;
    let sawDeeper = false;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim()) {
        continue;
      }
      if (indentWidth(lines[j]) <= headerIndent) {
        break;
      }
      sawDeeper = true;
      end = j;
    }
    if (sawDeeper && end > i) {
      regions.push({ start: i, end });
    }
  }

  return normalizeFoldRegions(regions, lines);
}

interface TrackedFold extends FoldRegion {
  /** Trimmed header text when folded; a moved/edited header prunes. */
  header: string;
}

/**
 * What this extension has folded, per document URI. See the module
 * header for why this exists and what it cannot see.
 */
export class FoldTracker {
  private readonly byUri = new Map<string, Map<number, TrackedFold>>();

  record(uri: string, regions: FoldRegion[], lines: string[]): void {
    let folds = this.byUri.get(uri);
    if (!folds) {
      folds = new Map();
      this.byUri.set(uri, folds);
    }
    for (const region of normalizeFoldRegions(regions, lines)) {
      folds.set(region.start, {
        ...region,
        header: (lines[region.start] ?? '').trim(),
      });
    }
  }

  /** Forget the fold headed at `startLine`; true when one was tracked. */
  remove(uri: string, startLine: number): boolean {
    const folds = this.byUri.get(uri);
    if (!folds) {
      return false;
    }
    const removed = folds.delete(startLine);
    if (folds.size === 0) {
      this.byUri.delete(uri);
    }
    return removed;
  }

  clear(uri: string): void {
    this.byUri.delete(uri);
  }

  isFolded(uri: string, startLine: number): boolean {
    return this.byUri.get(uri)?.has(startLine) ?? false;
  }

  list(uri: string): FoldRegion[] {
    const folds = this.byUri.get(uri);
    if (!folds) {
      return [];
    }
    return [...folds.values()]
      .sort((a, b) => a.start - b.start)
      .map(({ start, end, label }) => ({ start, end, label }));
  }

  /**
   * Drop tracked folds that no longer match the document — header
   * edited or moved, or the region now runs past the end of file.
   * Returns how many were dropped, so the handler can say the list
   * may have changed rather than reciting lines that are not folded.
   */
  prune(uri: string, lines: string[]): number {
    const folds = this.byUri.get(uri);
    if (!folds) {
      return 0;
    }
    let dropped = 0;
    for (const [start, fold] of [...folds.entries()]) {
      const headerNow = (lines[start] ?? '').trim();
      if (start >= lines.length || fold.end >= lines.length || headerNow !== fold.header) {
        folds.delete(start);
        dropped += 1;
      }
    }
    if (folds.size === 0) {
      this.byUri.delete(uri);
    }
    return dropped;
  }
}

/** How many folded regions one list utterance names before counting. */
export const FOLDED_LIST_LIMIT = 8;

/** "function login, lines 1 to 7, 6 lines hidden" (1-based, spoken). */
export function describeFoldRegion(
  region: FoldRegion,
  language: FoldLanguage = 'en',
): string {
  const label = region.label ?? 'an unnamed region';
  const hidden = hiddenLineCount(region);
  if (language === 'hi') {
    return (
      `${label}, लाइन ${region.start + 1} से ${region.end + 1}, ` +
      `${hidden} ${hidden === 1 ? 'लाइन' : 'लाइनें'} छिपी हैं`
    );
  }
  return (
    `${label}, lines ${region.start + 1} to ${region.end + 1}, ` +
    `${hidden} ${hidden === 1 ? 'line' : 'lines'} hidden`
  );
}

/**
 * The spoken answer to "what is folded?": count, then each region
 * with its lines, capped so a fold-all on a big file stays one
 * utterance. An empty list says how to fold something instead of
 * just saying nothing is folded.
 */
export function formatFoldedList(
  regions: FoldRegion[],
  fileName: string,
  language: FoldLanguage = 'en',
): string {
  if (regions.length === 0) {
    return language === 'hi'
      ? `${fileName} में आवाज़ से कुछ भी फोल्ड नहीं है। "इस फंक्शन को फोल्ड करो" या "सब फोल्ड करो" कहो।`
      : `Nothing is folded by voice in ${fileName}. Say "fold this function" or "fold all".`;
  }
  const shown = regions.slice(0, FOLDED_LIST_LIMIT);
  const rest = regions.length - shown.length;
  const items = shown.map((region) => describeFoldRegion(region, language));
  if (language === 'hi') {
    const more = rest > 0 ? `, और ${rest} और` : '';
    return (
      `${fileName} में आवाज़ से ${regions.length} ` +
      `${regions.length === 1 ? 'हिस्सा' : 'हिस्से'} फोल्ड हैं: ` +
      `${items.join('; ')}${more}।`
    );
  }
  const more = rest > 0 ? `, and ${rest} more` : '';
  return (
    `${regions.length} ${regions.length === 1 ? 'region' : 'regions'} ` +
    `folded by voice in ${fileName}: ${items.join('; ')}${more}.`
  );
}

/** Spoken confirmation for one fold/unfold of a single region. */
export function formatFoldResult(
  action: 'fold' | 'unfold',
  region: FoldRegion,
  language: FoldLanguage = 'en',
  already = false,
): string {
  const described = describeFoldRegion(region, language);
  if (language === 'hi') {
    if (already) {
      return action === 'fold'
        ? `${described} — यह पहले से फोल्ड है।`
        : `${described} — यह फोल्ड नहीं था।`;
    }
    return action === 'fold'
      ? `फोल्ड किया: ${described}।`
      : `खोला: ${described}।`;
  }
  if (already) {
    return action === 'fold'
      ? `${described} — already folded.`
      : `${described} — it was not folded.`;
  }
  return action === 'fold' ? `Folded ${described}.` : `Unfolded ${described}.`;
}

/** Spoken confirmation for fold-all / unfold-all. */
export function formatFoldAllResult(
  action: 'fold' | 'unfold',
  count: number,
  fileName: string,
  language: FoldLanguage = 'en',
): string {
  if (language === 'hi') {
    return action === 'fold'
      ? `${fileName} में सब फोल्ड किया: ${count} ${count === 1 ? 'हिस्सा' : 'हिस्से'}। "क्या फोल्ड है" कहकर सूची सुनो।`
      : `${fileName} में सब खोला: ${count} ${count === 1 ? 'हिस्सा खुला' : 'हिस्से खुले'}।`;
  }
  return action === 'fold'
    ? `Folded all ${count} ${count === 1 ? 'region' : 'regions'} in ${fileName}. Say "what is folded" to hear them.`
    : `Unfolded everything in ${fileName}: ${count} ${count === 1 ? 'region' : 'regions'} opened.`;
}
