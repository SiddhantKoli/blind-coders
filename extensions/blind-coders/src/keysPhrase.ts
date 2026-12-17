/**
 * Keyboard-shortcut voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason cronPhrase.ts exists).
 *
 * Every phrase must carry the word "shortcut" (or शॉर्टकट /
 * "keybinding" / "which keys"), so neighbours keep their intents:
 * "help with shortcuts" is help (no "shortcut for" / list form),
 * "read my settings" and "open settings" are settings, "save the
 * file" still saves. The action after "shortcut for" is captured
 * whole and looked up in keysPure's table by the handler — an
 * action that is not in the table gets an honest "not in my list",
 * never an invented shortcut. Category lists are capped in
 * keysPure. Negations are refused outright. Hindi/Hinglish asks
 * ("save ka shortcut kya hai") are answered in Hindi, key names
 * staying English.
 */

import type { Intent } from './parser';
import { resolveCategory } from './keysPure';

const KEYWORD = /\bshortcuts?\b|\bkeybindings?\b|शॉर्टकट|\bwhich keys\b|\bwhat keys\b/;

const LIST_ALL_EN = new Set([
  'list shortcuts',
  'list all shortcuts',
  'show shortcuts',
  'show all shortcuts',
  'what shortcuts do you know',
  'which shortcuts do you know',
  'list keyboard shortcuts',
  'show keyboard shortcuts',
]);

const LIST_ALL_HI = new Set([
  'shortcuts batao',
  'saare shortcuts batao',
  'sab shortcuts batao',
  'shortcuts ki list batao',
  'शॉर्टकट बताओ',
  'सारे शॉर्टकट बताओ',
]);

export function parseKeysPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\bshortcut (?:mat|nahi|nahin) (?:batao|bolo)\b/.test(text) ||
    (/शॉर्टकट/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  // "help with shortcuts" belongs to help, not here.
  if (/^help\b/.test(text)) {
    return undefined;
  }

  if (LIST_ALL_EN.has(text)) {
    return { type: 'listShortcuts', language: 'en' };
  }
  if (LIST_ALL_HI.has(text)) {
    return { type: 'listShortcuts', language: 'hi' };
  }

  // Category lists, English: "list shortcuts for editing",
  // "list editing shortcuts", "what are the debugging shortcuts".
  const listFor =
    /^(?:list|show|tell me|read)(?: me)? (?:the )?shortcuts? for (.+)$/.exec(
      text,
    ) ??
    /^(?:list|show|tell me|read)(?: me)? (?:the )?(.+?) shortcuts$/.exec(
      text,
    ) ??
    /^what are the (.+?) shortcuts$/.exec(text);
  if (listFor) {
    const category = resolveCategory(listFor[1]);
    if (category) {
      return { type: 'listShortcuts', category, language: 'en' };
    }
    // "list shortcuts for cooking" — a category we do not have is
    // still ours to answer honestly, not a neighbour's to swallow.
    if (/shortcuts? for/.test(text)) {
      return {
        type: 'listShortcuts',
        category: listFor[1].trim(),
        language: 'en',
      };
    }
    return undefined;
  }

  // Category lists, Hindi/Hinglish: "editing ke shortcuts batao",
  // "debugging shortcuts batao", "editing के शॉर्टकट बताओ".
  const listHi =
    /^(.+?)(?: ke| ki)? shortcuts? (?:batao|list karo|dikhao)$/.exec(
      text,
    ) ?? /^(.+?)(?: के| की)? शॉर्टकट (?:बताओ|दिखाओ)$/.exec(text);
  if (listHi) {
    const category = resolveCategory(listHi[1]);
    if (category) {
      return { type: 'listShortcuts', category, language: 'hi' };
    }
    // "comment karne ka shortcut batao" also matches the list shape
    // with "comment karne ka" as its head — that is one action, so
    // fall through to the action form below. A truly unknown
    // category ("cooking ke shortcuts batao") is still ours to
    // answer honestly.
    if (!/ (?:ka|ki) shortcut /.test(text)) {
      return {
        type: 'listShortcuts',
        category: listHi[1].trim(),
        language: 'hi',
      };
    }
  }

  // One action, English: "what is the shortcut for save",
  // "shortcut for comment", "which keys for go to definition",
  // "what keys do i press to format document",
  // "how do i save with the keyboard" carries no keyword and is
  // deliberately not claimed.
  const actionEn =
    /^(?:what(?:'s| is)|tell me|show me|give me)?\s*(?:the )?(?:keyboard )?shortcut for (.+)$/.exec(
      text,
    ) ??
    /^(?:which|what) keys? (?:do i press )?(?:for|to) (.+)$/.exec(text) ??
    /^keybinding for (.+)$/.exec(text);
  if (actionEn) {
    const action = actionEn[1].trim();
    if (action) {
      return { type: 'shortcutFor', action, language: 'en' };
    }
    return undefined;
  }

  // One action, Hindi/Hinglish: "save ka shortcut kya hai",
  // "comment karne ka shortcut batao", "terminal ka shortcut",
  // "सेव का शॉर्टकट क्या है".
  const actionHi =
    /^(.+?) (?:ka|ki|ke liye) shortcut (?:kya hai|batao|hai kya)$/.exec(
      text,
    ) ??
    /^(.+?) ka shortcut$/.exec(text) ??
    /^(.+?) (?:का|की|के लिए) शॉर्टकट (?:क्या है|बताओ)$/.exec(text);
  if (actionHi) {
    const action = actionHi[1].trim();
    if (action) {
      return { type: 'shortcutFor', action, language: 'hi' };
    }
  }
  return undefined;
}
