/**
 * Structural selection / navigation handlers — VS Code wiring for
 * structuralPure.ts (loop 13, FEATURE AB).
 *
 * "Go to matching bracket" jumps between paired delimiters,
 * "select inside / including brackets, parentheses, braces,
 * quotes" selects a pair's content or the pair whole, and
 * "expand / shrink selection" walks the smart-select ladder:
 * word, inside the pair, including the pair, the line, the
 * block, the function. The function rung prefers the language's
 * symbol provider and falls back to the signature scan in
 * selectEditPure.ts, the same order "select this function" uses.
 * Every result is spoken with what was selected, its lines and
 * its character count; no pair around the cursor is said plainly
 * and nothing moves. Asked in Hindi, answers are spoken in Hindi.
 *
 * Shrink remembers the exact selections expand walked through
 * (per file, dropped when the document changes or the selection
 * is moved by hand), so shrinking retraces the same rungs.
 * Without that memory it takes the largest structural rung
 * strictly inside the current selection.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { findBlockRange, findFunctionRange } from './selectEditPure';
import {
  buildExpandCandidates,
  candidateLabel,
  findEnclosingPair,
  findMatchingDelimiter,
  formatMatchingJump,
  formatStructuralSelection,
  lineColumnToOffset,
  nextExpandCandidate,
  offsetToLineColumn,
  pairIncludingRange,
  pairInsideRange,
  prevShrinkCandidate,
  structuralFailure,
} from './structuralPure';
import type {
  OffsetRange,
  RequestedPair,
  StructuralCandidate,
  StructuralLanguage,
} from './structuralPure';
import { documentSymbols, enclosingSymbol } from './understand';

interface EditorText {
  editor: vscode.TextEditor;
  lines: string[];
  text: string;
}

async function editorText(
  speak: SpeakFn,
  language: StructuralLanguage,
): Promise<EditorText | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(structuralFailure('noFile', language));
    return undefined;
  }
  const lines: string[] = [];
  for (let i = 0; i < editor.document.lineCount; i++) {
    lines.push(editor.document.lineAt(i).text);
  }
  return { editor, lines, text: lines.join('\n') };
}

function offsetOf(lines: string[], position: vscode.Position): number {
  let offset = 0;
  for (let i = 0; i < position.line && i < lines.length; i++) {
    offset += lines[i].length + 1;
  }
  return offset + position.character;
}

function positionOf(text: string, offset: number): vscode.Position {
  const { line, column } = offsetToLineColumn(text, offset);
  return new vscode.Position(line, column);
}

/** Current selection as offsets, whichever end is active. */
function currentRange({ editor, lines }: EditorText): OffsetRange {
  const anchor = offsetOf(lines, editor.selection.anchor);
  const active = offsetOf(lines, editor.selection.active);
  return {
    start: Math.min(anchor, active),
    end: Math.max(anchor, active),
  };
}

function applySelection(
  { editor, text }: EditorText,
  range: OffsetRange,
): void {
  const from = positionOf(text, range.start);
  const to = positionOf(text, range.end);
  editor.selection = new vscode.Selection(from, to);
  editor.revealRange(new vscode.Range(from, to));
}

function sameRange(a: OffsetRange, b: OffsetRange): boolean {
  return a.start === b.start && a.end === b.end;
}

// Selections expand walked through, for shrink to retrace. One
// file at a time; any edit (version change) or manual selection
// move (current range no longer matches) discards it.
interface ExpandHistory {
  uri: string;
  version: number;
  stack: OffsetRange[];
  current: OffsetRange;
}
let expandHistory: ExpandHistory | undefined;

function historyFor(
  { editor }: EditorText,
  current: OffsetRange,
): ExpandHistory | undefined {
  if (
    expandHistory &&
    expandHistory.uri === editor.document.uri.toString() &&
    expandHistory.version === editor.document.version &&
    sameRange(expandHistory.current, current)
  ) {
    return expandHistory;
  }
  return undefined;
}

/** "Go to matching bracket" — jump to the paired delimiter. */
export async function goToMatchingBracket(
  speak: SpeakFn,
  language: StructuralLanguage = 'en',
): Promise<void> {
  const context = await editorText(speak, language);
  if (!context) {
    return;
  }
  const cursor = offsetOf(context.lines, context.editor.selection.active);
  const jump = findMatchingDelimiter(context.text, cursor);
  if (!jump) {
    await speak(structuralFailure('notOnBracket', language));
    return;
  }
  expandHistory = undefined;
  applySelection(context, { start: jump.to, end: jump.to });
  await speak(formatMatchingJump(context.text, jump, language));
}

async function selectPair(
  action: 'inside' | 'including',
  requested: RequestedPair,
  speak: SpeakFn,
  language: StructuralLanguage,
): Promise<void> {
  const context = await editorText(speak, language);
  if (!context) {
    return;
  }
  if (context.text.trim() === '') {
    await speak(structuralFailure('emptyFile', language));
    return;
  }
  const anchor = currentRange(context).start;
  const pair = findEnclosingPair(context.text, anchor, requested);
  if (!pair) {
    await speak(structuralFailure('noPair', language, requested));
    return;
  }
  const range =
    action === 'inside' ? pairInsideRange(pair) : pairIncludingRange(pair);
  expandHistory = undefined;
  applySelection(context, range);
  await speak(
    formatStructuralSelection(
      context.text,
      range,
      candidateLabel(
        { ...range, kind: action, pairKind: pair.kind },
        language,
      ),
      'selected',
      language,
    ),
  );
}

/** "Select inside brackets / parentheses / braces / quotes". */
export async function selectInsidePair(
  requested: RequestedPair,
  speak: SpeakFn,
  language: StructuralLanguage = 'en',
): Promise<void> {
  return selectPair('inside', requested, speak, language);
}

/** "Select including brackets" — the pair, delimiters and all. */
export async function selectIncludingPair(
  requested: RequestedPair,
  speak: SpeakFn,
  language: StructuralLanguage = 'en',
): Promise<void> {
  return selectPair('including', requested, speak, language);
}

/** Whole-line range as offsets, for block/function rungs. */
function wholeLines(
  text: string,
  lines: string[],
  startLine: number,
  endLine: number,
): OffsetRange {
  return {
    start: lineColumnToOffset(text, startLine, 0),
    end: lineColumnToOffset(text, endLine, (lines[endLine] ?? '').length),
  };
}

/**
 * The ladder's top rungs: the block around the cursor and the
 * function around it (symbol provider first, scan fallback),
 * as whole-line candidates for buildExpandCandidates.
 */
async function blockAndFunctionCandidates(
  context: EditorText,
): Promise<StructuralCandidate[]> {
  const { editor, lines, text } = context;
  const cursorLine = editor.selection.start.line;
  const candidates: StructuralCandidate[] = [];
  const block = findBlockRange(lines, cursorLine);
  if (block) {
    candidates.push({
      ...wholeLines(text, lines, block.start, block.end),
      kind: 'block',
    });
  }
  let symbol: vscode.DocumentSymbol | undefined;
  try {
    const symbols = await documentSymbols(editor.document.uri);
    symbol = symbols
      ? enclosingSymbol(symbols, editor.selection.start, true)
      : undefined;
  } catch {
    symbol = undefined;
  }
  if (symbol) {
    candidates.push({
      ...wholeLines(
        text,
        lines,
        symbol.range.start.line,
        symbol.range.end.line,
      ),
      kind: 'function',
      name: symbol.name,
    });
  } else {
    const found = findFunctionRange(lines, cursorLine);
    if (found) {
      candidates.push({
        ...wholeLines(text, lines, found.range.start, found.range.end),
        kind: 'function',
        name: found.name,
      });
    }
  }
  return candidates;
}

/** "Expand selection" — one rung up the structural ladder. */
export async function expandSelection(
  speak: SpeakFn,
  language: StructuralLanguage = 'en',
): Promise<void> {
  const context = await editorText(speak, language);
  if (!context) {
    return;
  }
  if (context.text.trim() === '') {
    await speak(structuralFailure('emptyFile', language));
    return;
  }
  const current = currentRange(context);
  const candidates = buildExpandCandidates(
    context.text,
    current,
    await blockAndFunctionCandidates(context),
  );
  const next = nextExpandCandidate(candidates, current);
  if (!next) {
    await speak(structuralFailure('noExpand', language));
    return;
  }
  const history = historyFor(context, current);
  expandHistory = {
    uri: context.editor.document.uri.toString(),
    version: context.editor.document.version,
    stack: [...(history?.stack ?? []), current],
    current: { start: next.start, end: next.end },
  };
  applySelection(context, next);
  await speak(
    formatStructuralSelection(
      context.text,
      next,
      candidateLabel(next, language),
      'expanded',
      language,
    ),
  );
}

/** "Shrink selection" — one rung back down, retracing expand. */
export async function shrinkSelection(
  speak: SpeakFn,
  language: StructuralLanguage = 'en',
): Promise<void> {
  const context = await editorText(speak, language);
  if (!context) {
    return;
  }
  if (context.text.trim() === '') {
    await speak(structuralFailure('emptyFile', language));
    return;
  }
  const current = currentRange(context);
  const history = historyFor(context, current);
  if (history && history.stack.length > 0) {
    const previous = history.stack[history.stack.length - 1];
    expandHistory = {
      ...history,
      stack: history.stack.slice(0, -1),
      current: previous,
    };
    applySelection(context, previous);
    // Name the rung landed on; the bare cursor it started from
    // is named as such instead of as an empty selection.
    let label: string;
    if (previous.start === previous.end) {
      label = language === 'hi' ? 'cursor' : 'the cursor';
    } else {
      const candidates = buildExpandCandidates(
        context.text,
        previous,
        await blockAndFunctionCandidates(context),
      );
      const rung = candidates.find((c) => sameRange(c, previous));
      label = rung
        ? candidateLabel(rung, language)
        : language === 'hi'
          ? 'पिछला selection'
          : 'the previous selection';
    }
    await speak(
      formatStructuralSelection(
        context.text,
        previous,
        label,
        'shrunk',
        language,
      ),
    );
    return;
  }
  const candidates = buildExpandCandidates(
    context.text,
    current,
    await blockAndFunctionCandidates(context),
  );
  const previous = prevShrinkCandidate(candidates, current);
  if (!previous) {
    await speak(structuralFailure('noShrink', language));
    return;
  }
  expandHistory = undefined;
  applySelection(context, previous);
  await speak(
    formatStructuralSelection(
      context.text,
      previous,
      candidateLabel(previous, language),
      'shrunk',
      language,
    ),
  );
}
