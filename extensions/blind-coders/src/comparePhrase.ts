/**
 * Compare-files voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason fileFormatPhrase.ts exists). The
 * parser calls this beside the file-format phrases, before the
 * Hindi tables, "go to symbol" and voice search.
 *
 * The git diff-review family keeps every phrase it had: "review
 * changes", "show diff", "next change", "next hunk", "next diff",
 * "previous change", "diff summary" and "what changed" match
 * nothing here — stepping through a file comparison is "next
 * difference", never "next change". Clipboard neighbours ("read
 * clipboard", "paste clipboard") are untouched too. English,
 * Hinglish and Devanagari forms live here; asked in Hindi or
 * Hinglish, the answer is spoken back in Hindi (language: 'hi').
 * Negations are refused outright — "do not compare with auth"
 * compares nothing.
 */

import type { Intent } from './parser';

const CLIPBOARD_EN = new Set([
  'compare this file with clipboard',
  'compare this file with the clipboard',
  'compare with clipboard',
  'compare with the clipboard',
  'compare file with clipboard',
  'compare this file to clipboard',
  'compare this file to the clipboard',
  'compare clipboard with this file',
  'diff this file with clipboard',
  'diff this file with the clipboard',
  'diff with clipboard',
  'how does this file differ from the clipboard',
  'how does this file differ from clipboard',
  'what is different from the clipboard',
  'what differs from the clipboard',
]);

const CLIPBOARD_HI = new Set([
  'is file ko clipboard se compare karo',
  'file ko clipboard se compare karo',
  'clipboard se compare karo',
  'clipboard se farak batao',
  'is file aur clipboard mein farak batao',
  'file aur clipboard mein farak batao',
  'इस फाइल की क्लिपबोर्ड से तुलना करो',
  'इस फ़ाइल की क्लिपबोर्ड से तुलना करो',
  'क्लिपबोर्ड से तुलना करो',
  'इस फाइल और क्लिपबोर्ड में फर्क बताओ',
  'क्लिपबोर्ड से फर्क बताओ',
]);

const NEXT_EN = new Set([
  'next difference',
  'go to next difference',
  'show next difference',
  'next diff difference',
]);
const PREVIOUS_EN = new Set([
  'previous difference',
  'prev difference',
  'go to previous difference',
  'show previous difference',
]);
const NEXT_HI = new Set([
  'agla farak',
  'agla difference',
  'next farak',
  'अगला अंतर',
  'अगला फर्क',
  'अगला फ़र्क',
]);
const PREVIOUS_HI = new Set([
  'pichhla farak',
  'pichla farak',
  'pichhla difference',
  'previous farak',
  'पिछला अंतर',
  'पिछला फर्क',
  'पिछला फ़र्क',
]);

/** Names that are not an open file: git refs and scaffolding words
 * fall through, so "compare with git" is never read as a file and
 * the git phrases keep their meanings. */
const NOT_A_FILE = new Set([
  'git',
  'head',
  'main',
  'master',
  'the diff',
  'diff',
  'changes',
  'the changes',
  'previous version',
  'the previous version',
  'last commit',
  'the last commit',
  'me',
  'this',
  'that',
  'it',
  'them',
  'files',
  'the file',
  'this file',
]);

const KEYWORDS =
  /\b(?:compare|difference|differences)\b|तुलना|अंतर|फर्क|फ़र्क|\bfarak\b/;

function cleanName(raw: string): string {
  return raw
    .trim()
    .replace(/^[\"']|[\"']$/g, '')
    .replace(/^(?:the\s+)?file\s+/, '')
    .replace(/\s+file$/, '')
    .trim();
}

export function parseComparePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first, in all three spellings: refused as unknown,
  // never read as the comparison they negate. Only phrases carrying
  // a compare keyword are claimed, so neighbours keep their own
  // negation handling.
  if (
    KEYWORDS.test(text) &&
    (/^(?:do not|don't|dont|never)\b/.test(text) ||
      /\bmat karo\b/.test(text) ||
      /\bcompare mat\b/.test(text) ||
      /^(?:nahi|nahin)\b/.test(text) ||
      /मत करो/.test(text) ||
      /^नहीं/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (CLIPBOARD_EN.has(text)) {
    return { type: 'compareWithClipboard', language: 'en' };
  }
  if (CLIPBOARD_HI.has(text)) {
    return { type: 'compareWithClipboard', language: 'hi' };
  }
  if (NEXT_EN.has(text)) {
    return { type: 'stepDifference', direction: 'next', language: 'en' };
  }
  if (PREVIOUS_EN.has(text)) {
    return { type: 'stepDifference', direction: 'previous', language: 'en' };
  }
  if (NEXT_HI.has(text)) {
    return { type: 'stepDifference', direction: 'next', language: 'hi' };
  }
  if (PREVIOUS_HI.has(text)) {
    return { type: 'stepDifference', direction: 'previous', language: 'hi' };
  }

  // "compare with auth" / "diff this file with auth.js" /
  // "how does this file differ from auth".
  const english =
    /^(?:compare|diff)(?: this file| the file| file)? (?:with|to|against) (.+)$/.exec(
      text,
    ) ??
    /^how does this file differ from (.+)$/.exec(text) ??
    /^compare (.+?) with this file$/.exec(text);
  if (english) {
    const name = cleanName(english[1]);
    if (name === 'clipboard' || name === 'the clipboard') {
      return { type: 'compareWithClipboard', language: 'en' };
    }
    if (!name || NOT_A_FILE.has(name)) {
      return undefined;
    }
    return { type: 'compareWithOpenFile', name, language: 'en' };
  }

  // Hinglish: "auth se compare karo", "is file ko auth se compare
  // karo", "auth ke saath compare karo".
  const hinglish =
    /^(?:is file ko |file ko )?(.+?) (?:se|ke saath) compare karo$/.exec(text);
  if (hinglish) {
    const name = cleanName(hinglish[1]);
    if (name === 'clipboard') {
      return { type: 'compareWithClipboard', language: 'hi' };
    }
    if (!name || NOT_A_FILE.has(name)) {
      return undefined;
    }
    return { type: 'compareWithOpenFile', name, language: 'hi' };
  }

  // Devanagari: "auth से तुलना करो", "इस फाइल की auth से तुलना करो",
  // "auth के साथ तुलना करो".
  const hindi =
    /^(?:इस (?:फाइल|फ़ाइल) की |फाइल की |फ़ाइल की )?(.+?) (?:से|के साथ) तुलना करो$/.exec(
      text,
    );
  if (hindi) {
    const name = cleanName(hindi[1]);
    if (name === 'क्लिपबोर्ड') {
      return { type: 'compareWithClipboard', language: 'hi' };
    }
    if (!name || NOT_A_FILE.has(name)) {
      return undefined;
    }
    return { type: 'compareWithOpenFile', name, language: 'hi' };
  }
  return undefined;
}
