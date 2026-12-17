/**
 * Keybinding conflict voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * keysPhrase.ts exists). The parser calls this right after
 * help and before the Windows shortcut reader, so "which
 * shortcuts conflict" reaches the conflict reader while
 * "what is the shortcut for save" and "list shortcuts for
 * editing" (no conflict or bound wording) keep the shortcut
 * table, "read my settings" stays settings, and "help with
 * shortcuts" stays help above.
 *
 * Exact phrases plus one validated prefix form: "what is
 * bound to ctrl alt space" is claimed only when what
 * follows really parses as a key (spokenKeyToNormalized),
 * so "what is bound to happen" is never hijacked. English,
 * Hinglish and Devanagari Hindi; Hindi and Hinglish asks
 * are answered in Hindi (Devanagari). Negations are refused
 * outright as unknown, never read as the command they
 * negate — and only phrases carrying our keywords are
 * claimed, so a negated neighbour keeps its own path.
 */

import type { Intent } from './parser';
import { spokenKeyToNormalized } from './keyConflictsPure';

const KEYWORD =
  /\bkeybindings?\b|\bshortcuts?\b|\bbound\b|\bconflicts?\b|\bconflicting\b|शॉर्टकट|बाउंड/;

const CHECK_EN = new Set([
  'check my keybindings for conflicts',
  'check keybindings for conflicts',
  'check my shortcuts for conflicts',
  'check shortcuts for conflicts',
  'check for keybinding conflicts',
  'check keybinding conflicts',
  'check my keybindings',
  'explain these keybindings',
  'explain my keybindings',
  'explain the keybindings',
  'explain this keybindings file',
  'are there keybinding conflicts',
  'are there any keybinding conflicts',
  'do my keybindings conflict',
  'do my shortcuts conflict',
]);

const WHICH_EN = new Set([
  'which shortcuts conflict',
  'which keybindings conflict',
  'what shortcuts conflict',
  'which shortcuts are conflicting',
  'which keybindings are conflicting',
  'list conflicting shortcuts',
  'list conflicting keybindings',
  'list keybinding conflicts',
  'show conflicting shortcuts',
  'show conflicting keybindings',
  'which keys conflict',
]);

const CHECK_HI = new Set([
  'meri keybindings check karo',
  'keybindings check karo',
  'keybindings ke conflicts batao',
  'keybindings mein conflicts batao',
  'in keybindings ko samjhao',
  'meri keybindings samjhao',
  'मेरी keybindings check करो',
  'keybindings check करो',
  'keybindings के conflicts बताओ',
  'इन keybindings को समझाओ',
  'मेरी keybindings समझाओ',
]);

const WHICH_HI = new Set([
  'kaun se shortcuts conflict karte hain',
  'kaun si keybindings conflict karti hain',
  'conflicting shortcuts batao',
  'conflicting keybindings batao',
  'कौन से shortcuts conflict करते हैं',
  'कौन सी keybindings conflict करती हैं',
  'conflicting shortcuts बताओ',
]);

export function parseKeyConflictsPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // The "what does <key> do" form carries no keyword, so it
  // is gated by its anchored shape plus key validation
  // below instead.
  if (!KEYWORD.test(text) && !/^what does .+ do$/.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /\bnahi(?:n)?\b.*\b(?:keybindings?|shortcuts?|conflicts?|bound)\b/.test(
      text,
    ) ||
    /मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }

  if (CHECK_EN.has(text)) {
    return { type: 'keybindingConflicts', language: 'en' };
  }
  if (WHICH_EN.has(text)) {
    return { type: 'whichShortcutsConflict', language: 'en' };
  }
  if (CHECK_HI.has(text)) {
    return { type: 'keybindingConflicts', language: 'hi' };
  }
  if (WHICH_HI.has(text)) {
    return { type: 'whichShortcutsConflict', language: 'hi' };
  }

  // "What is bound to ctrl alt space" — claimed only when
  // the tail really is a key, so idioms and neighbours
  // ("what is bound to happen", "what does this file do")
  // are never hijacked.
  const boundEn =
    /^(?:what(?:'s| is)|which command is|what command is) bound to (.+)$/.exec(
      text,
    ) ?? /^what does (.+?) do$/.exec(text);
  if (boundEn && spokenKeyToNormalized(boundEn[1])) {
    return {
      type: 'boundToKey',
      key: boundEn[1].trim(),
      language: 'en',
    };
  }

  // "ctrl alt space par kya bound hai" / "ctrl alt space
  // पर क्या bound है" — same key validation.
  const boundHi =
    /^(.+?) (?:par|pe) kya bound hai$/.exec(text) ??
    /^(.+?) पर क्या bound है$/.exec(text);
  if (boundHi && spokenKeyToNormalized(boundHi[1])) {
    return {
      type: 'boundToKey',
      key: boundHi[1].trim(),
      language: 'hi',
    };
  }
  return undefined;
}
