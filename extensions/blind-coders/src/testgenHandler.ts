/**
 * Voice test generation — VS Code wiring.
 *
 * "Generate tests for this function" writes a test file for the
 * function under the cursor, next to its source file, and opens it.
 * Without a Muse key (or when the phrase has no "with Muse"), the
 * file is the deterministic sketch from testgen.ts — node:test for
 * JavaScript/TypeScript, pytest for Python — with TODOs where the
 * expected values go. With a key and "with Muse", Muse writes the
 * tests instead (requestMuseTests in museExplain.ts); if that call
 * fails, the handler says why and falls back to the deterministic
 * sketch rather than leaving the user with nothing.
 *
 * An existing test file is never overwritten: it is opened and the
 * user is told it is already there.
 *
 * The result tells the TDD loop which test file the run will exercise
 * (undefined when no function is under the cursor or its signature
 * cannot be read).
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { detectLanguage } from './codegen';
import { MUSE_KEY_NEEDED, requestMuseTests } from './museExplain';
import {
  enclosingClassName,
  generateTests,
  parseFunctionSignature,
  testFileNameFor,
} from './testgen';
import { MUSE_API_KEY_SECRET, documentSymbols, enclosingSymbol } from './understand';

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

function dirName(fsPath: string): string {
  const parts = fsPath.split(/[\\/]/);
  parts.pop();
  return parts.join('/') || '/';
}

/** What the TDD loop needs after generation: the test file to watch. */
export interface GeneratedTestFile {
  /** File name only, e.g. `math.test.js`. */
  fileName: string;
  /** Full URI of the test file. */
  uri: vscode.Uri;
  /** Name of the function the tests cover. */
  functionName: string;
  /** True when the file was just written; false when it already existed. */
  created: boolean;
}

/** "Generate tests for this function" (say "with Muse" for AI tests). */
export async function generateTestsForFunction(
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
  preferMuse = false,
): Promise<GeneratedTestFile | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return undefined;
  }
  const doc = editor.document;
  const position = editor.selection.active;
  const symbols = await documentSymbols(doc.uri);
  const symbol = symbols ? enclosingSymbol(symbols, position, true) : undefined;
  if (!symbol) {
    await speak(
      'Move the cursor inside a function, then ask again — I could not find a function here.',
    );
    return undefined;
  }

  const language = detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  const startLine = symbol.range.start.line;
  const endLine = symbol.range.end.line;
  const sourceLines: string[] = [];
  for (let i = startLine; i <= endLine && sourceLines.length < 500; i++) {
    sourceLines.push(doc.lineAt(i).text);
  }
  const signature = parseFunctionSignature(sourceLines.join('\n'), language);
  if (!signature) {
    await speak(
      `I could not read the signature of ${symbol.name}, so I cannot generate tests for it.`,
    );
    return undefined;
  }
  if (signature.isMethod) {
    const allLines: string[] = [];
    for (let i = 0; i <= startLine; i++) {
      allLines.push(doc.lineAt(i).text);
    }
    signature.className = enclosingClassName(allLines, startLine);
  }

  if (doc.isUntitled || !doc.fileName.includes('/') && !doc.fileName.includes('\\')) {
    await speak('Save this file first, then I can put a test file next to it.');
    return undefined;
  }
  const fileName = testFileNameFor(doc.fileName);
  const testUri = vscode.Uri.joinPath(
    vscode.Uri.file(dirName(doc.fileName)),
    fileName,
  );
  // Existence is decided by stat alone: if opening the existing file
  // then fails, that must never fall through to overwriting it.
  let testFileExists = false;
  try {
    await vscode.workspace.fs.stat(testUri);
    testFileExists = true;
  } catch {
    testFileExists = false;
  }
  if (testFileExists) {
    try {
      const existing = await vscode.workspace.openTextDocument(testUri);
      await vscode.window.showTextDocument(existing);
    } catch {
      // Still not overwriting it; just report that it is there.
    }
    await speak(
      `Tests for ${signature.name} already exist in ${fileName}. I opened them instead of overwriting.`,
    );
    return { fileName, uri: testUri, functionName: signature.name, created: false };
  }

  let text: string | undefined;
  let spoken: string | undefined;
  if (preferMuse) {
    let apiKey: string | undefined;
    try {
      apiKey = (await secrets?.get(MUSE_API_KEY_SECRET))?.trim();
    } catch {
      await speak('Could not read the Muse API key from secure storage.');
      return undefined;
    }
    if (!apiKey) {
      const sketch = generateTests(signature, baseName(doc.fileName), language);
      text = sketch.text;
      spoken = `${MUSE_KEY_NEEDED} I generated the deterministic test sketch instead. ${sketch.spoken}`;
    } else {
      const config = vscode.workspace.getConfiguration('blindCoders');
      const result = await requestMuseTests(
        {
          apiKey,
          model: config.get<string>('museModel'),
          baseUrl: config.get<string>('museBaseUrl'),
        },
        { code: sourceLines.join('\n'), name: signature.name, language },
      );
      if ('code' in result) {
        text = result.code;
        spoken = `Muse generated tests for ${signature.name} in ${fileName}. Review them, then run the tests.`;
      } else {
        const sketch = generateTests(signature, baseName(doc.fileName), language);
        text = sketch.text;
        spoken = `${result.error} I generated the deterministic test sketch instead. ${sketch.spoken}`;
      }
    }
  } else {
    const sketch = generateTests(signature, baseName(doc.fileName), language);
    text = sketch.text;
    spoken = sketch.spoken;
  }

  // Re-check before writing: the Muse call above can take seconds,
  // and a test file created meanwhile must not be overwritten.
  try {
    await vscode.workspace.fs.stat(testUri);
    await speak(
      `Tests for ${signature.name} already exist in ${fileName}. I left them alone instead of overwriting.`,
    );
    return { fileName, uri: testUri, functionName: signature.name, created: false };
  } catch {
    // Still absent — write it below.
  }
  try {
    await vscode.workspace.fs.writeFile(testUri, Buffer.from(text, 'utf8'));
  } catch {
    await speak(`I could not write ${fileName} — the folder may be read-only.`);
    return undefined;
  }
  try {
    const testDoc = await vscode.workspace.openTextDocument(testUri);
    await vscode.window.showTextDocument(testDoc);
  } catch {
    // Written but not opened; the spoken summary still applies.
  }
  await speak(spoken);
  return { fileName, uri: testUri, functionName: signature.name, created: true };
}
