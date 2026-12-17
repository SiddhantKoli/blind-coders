/**
 * Reading voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import type { Intent } from './parser';

export function parseReadingPhrase(text: string): Intent | undefined {
  // --- Reading -----------------------------------------------------------
  // Where am I / spell-check / selection. Exact phrases, checked
  // before the read-* phrases below so "read character by character"
  // is never read as a plain read, and "what is selected" never as
  // read-selection (which reads the text but not its extent).
  if (
    text === 'where am i' ||
    text === 'where am i in this file' ||
    text === 'where am i in the file' ||
    text === 'what function am i in' ||
    text === 'which function am i in' ||
    text === 'what class am i in' ||
    text === 'which class am i in' ||
    text === 'which file am i in' ||
    text === 'what file am i in' ||
    text === 'tell me where i am'
  ) {
    return { type: 'whereAmI' };
  }
  if (
    text === 'spell this word' ||
    text === 'spell the word' ||
    text === 'spell current word' ||
    text === 'spell the current word' ||
    text === 'spell word' ||
    text === 'how is this word spelled' ||
    text === 'how do you spell this word'
  ) {
    return { type: 'spellWord' };
  }
  if (
    text === 'read character by character' ||
    text === 'read this character by character' ||
    text === 'read it character by character' ||
    text === 'character by character' ||
    text === 'spell this out' ||
    text === 'spell it out' ||
    text === 'spell selection' ||
    text === 'spell the selection'
  ) {
    return { type: 'readCharacters' };
  }
  if (
    text === 'what is selected' ||
    text === "what's selected" ||
    text === 'what have i selected' ||
    text === 'what did i select' ||
    text === 'describe selection' ||
    text === 'describe the selection'
  ) {
    return { type: 'whatIsSelected' };
  }
  if (
    text === 'read line' ||
    text === 'read this line' ||
    text === 'read current line' ||
    text === 'read the line' ||
    text === "what's this line" ||
    text === 'what is this line'
  ) {
    return { type: 'readLine' };
  }
  if (
    text === 'read selection' ||
    text === 'read selected text' ||
    text === 'read this' ||
    text === 'read what i selected' ||
    text === 'read the selection'
  ) {
    return { type: 'readSelection' };
  }
  if (
    text === 'read file' ||
    text === 'read this file' ||
    text === 'read current file' ||
    text === 'read the current file' ||
    text === 'read whole file' ||
    text === 'read the file' ||
    text === 'read entire file'
  ) {
    return { type: 'readFile' };
  }
  if (
    text === 'continue reading' ||
    text === 'keep reading' ||
    text === 'read more' ||
    text === 'read on' ||
    text === 'continue' ||
    text === 'more'
  ) {
    return { type: 'continueReading' };
  }
  if (
    text === 'read terminal' ||
    text === 'read the terminal' ||
    text === 'read terminal output' ||
    text === 'read the terminal output' ||
    text === 'what did it print' ||
    text === 'what did the terminal say' ||
    text === 'what did it say' ||
    text === 'what happened in the terminal' ||
    text === 'terminal output'
  ) {
    return { type: 'readTerminal' };
  }
  if (
    text === 'read it all' ||
    text === 'read all terminal output' ||
    text === 'read the whole terminal' ||
    text === 'read the whole terminal output' ||
    text === 'read entire terminal output'
  ) {
    return { type: 'readTerminalAll' };
  }
  if (
    text === 'read errors' ||
    text === 'read problems' ||
    text === 'read the errors' ||
    text === 'read the problems' ||
    text === "what's wrong" ||
    text === 'what is wrong' ||
    text === 'show errors' ||
    text === 'show problems'
  ) {
    return { type: 'readProblems' };
  }
  if (
    text === 'list errors' ||
    text === 'list problems' ||
    text === 'list errors in this file' ||
    text === 'list errors in the file' ||
    text === 'list problems in this file' ||
    text === 'errors in this file' ||
    text === 'how many errors in this file' ||
    text === 'how many problems in this file'
  ) {
    return { type: 'listErrors', scope: 'file' };
  }
  if (
    text === 'list errors in workspace' ||
    text === 'list errors in the workspace' ||
    text === 'list problems in the workspace' ||
    text === 'list errors in project' ||
    text === 'list errors in the project' ||
    text === 'list all errors' ||
    text === 'list all problems' ||
    text === 'all errors' ||
    text === 'errors in workspace' ||
    text === 'errors in the workspace' ||
    text === 'how many errors in the workspace' ||
    text === 'how many errors in the project' ||
    text === 'how many problems in the workspace'
  ) {
    return { type: 'listErrors', scope: 'workspace' };
  }
  if (
    text === 'next error' ||
    text === 'next problem' ||
    text === 'go to next error' ||
    text === 'go to the next error' ||
    text === 'jump to next error' ||
    text === 'jump to the next problem'
  ) {
    return { type: 'nextError' };
  }
  if (
    text === 'previous error' ||
    text === 'prev error' ||
    text === 'previous problem' ||
    text === 'prev problem' ||
    text === 'go to previous error' ||
    text === 'go to the previous error' ||
    text === 'jump to previous error' ||
    text === 'jump to the previous problem'
  ) {
    return { type: 'prevError' };
  }
  if (
    text === 'first error' ||
    text === 'first problem' ||
    text === 'go to first error' ||
    text === 'go to the first error'
  ) {
    return { type: 'firstError' };
  }
  if (
    text === 'last error' ||
    text === 'last problem' ||
    text === 'go to last error' ||
    text === 'go to the last error'
  ) {
    return { type: 'lastError' };
  }
  return undefined;
}
