/**
 * Sonified code map — VS Code wiring (see sonify.ts for the pure part).
 *
 * Reads the active editor's lines, speaks the structural summary, and
 * plays the tone walkthrough through the caller's `playTones` callback
 * (the extension passes the AudioPlayer, so the tones go out through
 * the same webview panel as speech and earcons). The active map is
 * kept in module state so "next function" / "previous function" can
 * walk it; playing a new file's structure replaces the map.
 *
 * No API key, no network, no mic is involved — the summary and the
 * tones are computed locally from the open file's text.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  analyzeFile,
  formatStructureSummary,
  sonifyFile,
  sonifyPcmChunks,
  SonifySession,
} from './sonify';

/** Play one synthesized PCM chunk (48 kHz 16-bit mono). */
export type PlayTonesFn = (pcm: Uint8Array) => void;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

function editorLines(editor: vscode.TextEditor): string[] {
  const lines: string[] = [];
  for (let i = 0; i < editor.document.lineCount; i++) {
    lines.push(editor.document.lineAt(i).text);
  }
  return lines;
}

function editorTabSize(editor: vscode.TextEditor): number {
  const tabSize = editor.options.tabSize;
  return typeof tabSize === 'number' && tabSize > 0 ? tabSize : 2;
}

/** The active sonified map, if the user has played one. */
let activeMap:
  | { fileName: string; uri: string; session: SonifySession }
  | undefined;

/** Forget the active map (used when a new file's structure is played). */
export function resetSonifyMap(): void {
  activeMap = undefined;
}

/** True when a sonified map is active for exactly this document. */
export function hasActiveMapFor(uri: string): boolean {
  return activeMap !== undefined && activeMap.uri === uri;
}

/**
 * "What does this file look like?" — speak the structural summary
 * only, no tones.
 */
export async function describeFileStructure(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const lines = editorLines(editor);
  const structure = analyzeFile(lines, editorTabSize(editor));
  await speak(
    formatStructureSummary(baseName(editor.document.fileName), structure),
  );
}

/**
 * "Play the structure of this file" / "sonify this file" — speak the
 * summary first, then play one tone per line through `playTones` and
 * remember the map so "next function" can walk it. Without a tone
 * callback (keyless / simulated runs) the summary and the map still
 * work; only the audible tones are skipped.
 */
export async function sonifyFileStructure(
  speak: SpeakFn,
  playTones?: PlayTonesFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const fileName = baseName(editor.document.fileName);
  const lines = editorLines(editor);
  const tabSize = editorTabSize(editor);
  const structure = analyzeFile(lines, tabSize);
  const notes = sonifyFile(lines, tabSize);
  await speak(formatStructureSummary(fileName, structure));
  activeMap = {
    fileName,
    uri: editor.document.uri.toString(),
    session: new SonifySession(notes, structure.functions),
  };
  if (playTones) {
    // Bounded chunks: a huge file must not become one enormous buffer.
    for (const chunk of sonifyPcmChunks(notes)) {
      playTones(chunk);
    }
  }
  // Playback is queued, not finished: say "playing", never "done",
  // while the tones are still sounding.
  if (structure.functions.length === 0) {
    await speak(
      `Playing sonified walkthrough: ${notes.length} tones, no functions to step through.`,
    );
    return;
  }
  await speak(
    `Playing sonified walkthrough: ${notes.length} tones, deepest nesting ` +
      `${structure.deepestNesting === 1 ? '1 level' : `${structure.deepestNesting} levels`}. ` +
      `Say next function to move through the map.`,
  );
}

async function moveToFunction(
  editor: vscode.TextEditor,
  fn: { name: string; kindLabel: string; line: number },
  position: number,
  total: number,
  speak: SpeakFn,
): Promise<void> {
  const lineIndex = fn.line - 1;
  const range = editor.document.lineAt(lineIndex).range;
  editor.selection = new vscode.Selection(range.start, range.start);
  editor.revealRange(range);
  const kind = fn.kindLabel.charAt(0).toUpperCase() + fn.kindLabel.slice(1);
  await speak(`${kind} ${position} of ${total}: ${fn.name}, line ${fn.line}.`);
}

/** "Next function" — step forward in the active sonified map. */
export async function nextSonifiedFunction(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  if (!activeMap) {
    await speak(
      'No sonified map yet. Say play the structure of this file first.',
    );
    return;
  }
  if (activeMap.uri !== editor.document.uri.toString()) {
    await speak(
      `The sonified map is for ${activeMap.fileName}, not this file. Say play the structure of this file first.`,
    );
    return;
  }
  const fn = activeMap.session.nextFunction();
  if (!fn) {
    const last = activeMap.session.current();
    await speak(
      last
        ? `Already at the last function: ${last.name}, line ${last.line}.`
        : 'This file has no functions to step through.',
    );
    return;
  }
  await moveToFunction(
    editor,
    fn,
    activeMap.session.currentIndex() + 1,
    activeMap.session.functionCount,
    speak,
  );
}

/** "Previous function" — step back in the active sonified map. */
export async function prevSonifiedFunction(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  if (!activeMap) {
    await speak(
      'No sonified map yet. Say play the structure of this file first.',
    );
    return;
  }
  if (activeMap.uri !== editor.document.uri.toString()) {
    await speak(
      `The sonified map is for ${activeMap.fileName}, not this file. Say play the structure of this file first.`,
    );
    return;
  }
  const fn = activeMap.session.prevFunction();
  if (!fn) {
    const first = activeMap.session.current();
    await speak(
      first
        ? `Already at the first function: ${first.name}, line ${first.line}.`
        : 'Say next function to start at the first function.',
    );
    return;
  }
  await moveToFunction(
    editor,
    fn,
    activeMap.session.currentIndex() + 1,
    activeMap.session.functionCount,
    speak,
  );
}
