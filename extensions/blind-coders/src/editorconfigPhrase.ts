/**
 * EditorConfig reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason makefilePhrase.ts exists). The
 * parser calls this beside the makefile phrases, before the
 * ask-codebase catch-all, the Hindi tables and the AI explain
 * phrases, so "what formatting rules apply to this file" is never
 * an AI question.
 *
 * Every phrase names the editorconfig, the formatting rules, or
 * the project indent, so neighbours keep their intents: "format
 * this document" stays the formatter, "read my settings" stays
 * settings, "explain this file" stays the file summary, "what
 * indent does this file use" stays the file-format reader (that
 * one reads the file itself; this one reads the project's
 * .editorconfig), "what is the tab size" is not claimed, and
 * "explain this editorconfig with ai" is left for the AI phrases.
 * Negations are refused outright. Asked in Hindi or Hinglish, the
 * answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this editorconfig',
  'explain the editorconfig',
  'explain editorconfig',
  'describe this editorconfig',
  'describe the editorconfig',
  'read this editorconfig',
  'read the editorconfig',
  'what is in this editorconfig',
  'what does this editorconfig say',
  'what is this editorconfig',
]);

const RULES_EN = new Set([
  'what formatting rules apply to this file',
  'which formatting rules apply to this file',
  'what formatting rules apply here',
  'formatting rules for this file',
  'what editorconfig rules apply to this file',
  'which editorconfig rules apply to this file',
  'what rules does editorconfig set for this file',
]);

const INDENT_EN = new Set([
  'what indent does this project use',
  'what indentation does this project use',
  'what indent does the project use',
  'what is the project indent',
  'what indent is set in editorconfig',
  'what indent does editorconfig set',
]);

const EXPLAIN_HI = new Set([
  'editorconfig samjhao',
  'yeh editorconfig samjhao',
  'ye editorconfig samjhao',
  'is editorconfig ko samjhao',
  'editorconfig batao',
  'editorconfig samjha do',
  'यह editorconfig समझाओ',
  'editorconfig समझाओ',
  'एडिटरकॉन्फ़िग समझाओ',
  'यह एडिटरकॉन्फ़िग समझाओ',
]);

const RULES_HI = new Set([
  'is file par kaun se formatting rules lagenge',
  'is file par kaun se formatting rules lagte hain',
  'is file ke formatting rules batao',
  'formatting rules batao',
  'is file par editorconfig ke kaun se rules lagenge',
  'इस file पर कौन से formatting rules लगेंगे',
  'इस फ़ाइल पर कौन से formatting rules लगेंगे',
  'formatting rules बताओ',
]);

const INDENT_HI = new Set([
  'is project mein indent kya hai',
  'is project ka indent kya hai',
  'project ka indent batao',
  'project mein indent kya hai',
  'editorconfig mein indent kya hai',
  'इस project में indent क्या है',
  'प्रोजेक्ट में इंडेंट क्या है',
  'project का indent बताओ',
]);

/** This reader is named at all: editorconfig, formatting rules, project indent. */
const KEYWORD =
  /\beditorconfig\b|\bformatting rules\b|\bproject\b.*\bindent|\bindent\b.*\bproject\b|एडिटरकॉन्फ़िग|इंडेंट/;

export function parseEditorconfigPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only negations aimed at
  // this reader are refused here; a negated neighbour ("do not
  // format this document") never passes the keyword gate above.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\b(?:mat|nahi|nahin)\b/.test(text) ||
    /मत|नहीं/.test(text)
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainEditorconfig', language: 'en' };
  }
  if (RULES_EN.has(text)) {
    return { type: 'editorconfigRulesForFile', language: 'en' };
  }
  if (INDENT_EN.has(text)) {
    return { type: 'editorconfigIndent', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainEditorconfig', language: 'hi' };
  }
  if (RULES_HI.has(text)) {
    return { type: 'editorconfigRulesForFile', language: 'hi' };
  }
  if (INDENT_HI.has(text)) {
    return { type: 'editorconfigIndent', language: 'hi' };
  }
  return undefined;
}
