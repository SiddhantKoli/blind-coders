/**
 * Document reading handlers — VS Code wiring for docReadPure.ts
 * (loop 14, FEATURE AF).
 *
 * "Read this paragraph", "next / previous paragraph", the same
 * for sentences, and "how many paragraphs in this document".
 * Built for markdown and text; in a code file the units are
 * blank-line blocks and the answer says so. The cursor moves to
 * the start of the unit read, so the next step continues from
 * there and other commands (read this line, spell this word)
 * agree with what was just heard. Stepping past either end
 * says so and nothing moves. Asked in Hindi, answers are
 * spoken in Hindi.
 *
 * The heading list itself is not duplicated here: "what's in
 * this file" (the outline) already speaks a markdown file's
 * headings through the symbol provider, and the count answer
 * points at it.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  docOffsetToLineColumn,
  docReadFailure,
  formatDocEdge,
  formatDocumentStats,
  formatParagraphRead,
  formatSentenceRead,
  resolveDocIndex,
  resolveDocMode,
  segmentDocument,
} from './docReadPure';
import type {
  DocDirection,
  DocReadLanguage,
  DocSegmentation,
} from './docReadPure';

interface EditorDoc {
  editor: vscode.TextEditor;
  /** Lines joined with '\n', so offsets match the pure module. */
  text: string;
  seg: DocSegmentation;
  cursor: number;
}

async function editorDoc(
  speak: SpeakFn,
  language: DocReadLanguage,
): Promise<EditorDoc | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(docReadFailure('noFile', language));
    return undefined;
  }
  const doc = editor.document;
  const lines: string[] = [];
  for (let i = 0; i < doc.lineCount; i++) {
    lines.push(doc.lineAt(i).text);
  }
  const text = lines.join('\n');
  const seg = segmentDocument(
    text,
    resolveDocMode(doc.fileName, doc.languageId),
  );
  if (seg.blocks.length === 0) {
    await speak(docReadFailure('empty', language));
    return undefined;
  }
  const active = editor.selection.active;
  let cursor = active.character;
  for (let i = 0; i < active.line && i < lines.length; i++) {
    cursor += lines[i].length + 1;
  }
  return { editor, text, seg, cursor };
}

function moveCursor({ editor, text }: EditorDoc, offset: number): void {
  const { line, column } = docOffsetToLineColumn(text, offset);
  const position = new vscode.Position(line, column);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position));
}

/** "Read this / next / previous paragraph" — move and speak. */
export async function readParagraph(
  direction: DocDirection,
  speak: SpeakFn,
  language: DocReadLanguage = 'en',
): Promise<void> {
  const context = await editorDoc(speak, language);
  if (!context) {
    return;
  }
  const index = resolveDocIndex(context.seg.blocks, context.cursor, direction);
  if (index === undefined) {
    await speak(
      formatDocEdge(
        'paragraph',
        direction === 'next' ? 'next' : 'previous',
        context.seg.blocks.length,
        language,
      ),
    );
    return;
  }
  moveCursor(context, context.seg.blocks[index].start);
  await speak(formatParagraphRead(context.seg, index, language));
}

/** "Read this / next / previous sentence" — move and speak. */
export async function readSentence(
  direction: DocDirection,
  speak: SpeakFn,
  language: DocReadLanguage = 'en',
): Promise<void> {
  const context = await editorDoc(speak, language);
  if (!context) {
    return;
  }
  const index = resolveDocIndex(
    context.seg.sentences,
    context.cursor,
    direction,
  );
  if (index === undefined) {
    await speak(
      formatDocEdge(
        'sentence',
        direction === 'next' ? 'next' : 'previous',
        context.seg.sentences.length,
        language,
      ),
    );
    return;
  }
  moveCursor(context, context.seg.sentences[index].start);
  await speak(formatSentenceRead(context.seg, index, language));
}

/** "How many paragraphs / headings in this document". */
export async function documentStats(
  speak: SpeakFn,
  language: DocReadLanguage = 'en',
): Promise<void> {
  const context = await editorDoc(speak, language);
  if (!context) {
    return;
  }
  await speak(formatDocumentStats(context.seg, language));
}
