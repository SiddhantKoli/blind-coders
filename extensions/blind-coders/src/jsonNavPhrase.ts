/**
 * JSON/YAML key-navigation voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason hoverPhrase.ts exists). The
 * parser calls this beside the hover/structural phrases, before
 * "go to symbol" and voice search, so "go to key scripts" is never
 * a symbol named key scripts — while neighbours keep their intents:
 * "go to function login", "go to line 42", "what's in this file"
 * (outline) and bare "where am i" match nothing here.
 *
 * Exact phrases only. English, Hinglish and Devanagari forms live
 * here; asked in Hindi/Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'). Negations are refused outright as unknown, so
 * "do not go to key scripts" never falls through to a symbol jump.
 */

import { isPlaceholderArg } from './parserHelpers';
import type { Intent } from './parser';

const LIST_EN = new Set([
  'what keys are here',
  'which keys are here',
  'what are the keys here',
  'list keys',
  'list the keys',
  'list keys here',
  'list keys in this object',
  'list the keys in this object',
  'what keys are in this object',
  'which keys are in this object',
  'what keys does this object have',
  'keys in this object',
  'show keys',
  'show the keys',
  'read keys',
  'read the keys',
  'what keys are in this json',
  'what keys are in this yaml',
]);

const LIST_HI = new Set([
  'keys batao',
  'keys sunao',
  'yahan kaun si keys hain',
  'yahan ki keys batao',
  'is object ki keys batao',
  'is object mein kaun si keys hain',
  'यहाँ कौन सी keys हैं',
  'यहां कौन सी keys हैं',
  'यहाँ की keys बताओ',
  'इस object की keys बताओ',
  'इस object में कौन सी keys हैं',
  'keys बताओ',
  'keys सुनाओ',
]);

const WHERE_EN = new Set([
  'where am i in this json',
  'where am i in this yaml',
  'where am i in this object',
  'where am i in this file structure',
  'what is my key path',
  "what's my key path",
  'key path',
  'show my key path',
  'read my key path',
  'json breadcrumb',
  'yaml breadcrumb',
]);

const WHERE_HI = new Set([
  'main is json mein kahan hoon',
  'main is yaml mein kahan hoon',
  'mera key path kya hai',
  'key path batao',
  'मैं इस json में कहाँ हूँ',
  'मैं इस yaml में कहाँ हूँ',
  'मेरा key path क्या है',
  'key path बताओ',
]);

const NEXT_EN = new Set([
  'next key',
  'go to next key',
  'go to the next key',
  'jump to next key',
  'jump to the next key',
]);

const PREV_EN = new Set([
  'previous key',
  'prev key',
  'go to previous key',
  'go to the previous key',
  'go to prev key',
  'jump to previous key',
  'jump to the previous key',
]);

const NEXT_HI = new Set([
  'agli key',
  'agli key par jao',
  'next key par jao',
  'अगली key',
  'अगली key पर जाओ',
]);

const PREV_HI = new Set([
  'pichli key',
  'pichhli key',
  'pichli key par jao',
  'previous key par jao',
  'पिछली key',
  'पिछली key पर जाओ',
]);

const VALUE_THIS_EN = new Set([
  'what is the value of this key',
  "what's the value of this key",
  'value of this key',
  'read the value of this key',
  'what value does this key have',
]);

const VALUE_THIS_HI = new Set([
  'is key ki value kya hai',
  'is key ka value batao',
  'इस key की value क्या है',
  'इस key का value बताओ',
]);

/** A spoken key name: unquoted, trimmed, not a placeholder. */
function cleanKeyName(raw: string | undefined): string | undefined {
  const name = (raw ?? '').replace(/^["']|["']$/g, '').trim();
  if (
    !name ||
    isPlaceholderArg(name) ||
    ['key', 'the key', 'this key', 'next', 'previous', 'prev'].includes(name)
  ) {
    return undefined;
  }
  return name;
}

export function parseJsonNavPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Negations first: a negated key ask is refused as unknown, never
  // read as the command it negates and never handed to go-to-symbol.
  if (
    /^(?:do not|don't|dont|never)\b.*\b(?:key|keys)\b/.test(text) ||
    /\bmat\s+(?:jao|batao|sunao)\b/.test(text) &&
      /\b(?:key|keys)\b/.test(text) ||
    /(?:मत|नहीं)\s+(?:जाओ|बताओ|सुनाओ)$/.test(text) &&
      /\b(?:key|keys)\b/.test(text)
  ) {
    return { type: 'unknown', raw };
  }

  if (LIST_EN.has(text)) {
    return { type: 'listDataKeys', language: 'en' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listDataKeys', language: 'hi' };
  }
  if (WHERE_EN.has(text)) {
    return { type: 'dataWhereAmI', language: 'en' };
  }
  if (WHERE_HI.has(text)) {
    return { type: 'dataWhereAmI', language: 'hi' };
  }
  if (NEXT_EN.has(text)) {
    return { type: 'nextDataKey', language: 'en' };
  }
  if (PREV_EN.has(text)) {
    return { type: 'prevDataKey', language: 'en' };
  }
  if (NEXT_HI.has(text)) {
    return { type: 'nextDataKey', language: 'hi' };
  }
  if (PREV_HI.has(text)) {
    return { type: 'prevDataKey', language: 'hi' };
  }
  if (VALUE_THIS_EN.has(text)) {
    return { type: 'dataKeyValue', language: 'en' };
  }
  if (VALUE_THIS_HI.has(text)) {
    return { type: 'dataKeyValue', language: 'hi' };
  }

  // "Go to key scripts" / "go to the name key" / "jump to key named
  // scripts". The word key is required, so symbol jumps are safe.
  let match =
    text.match(/^(?:go|jump) to (?:the )?key (?:named |called )?(.+)$/) ||
    text.match(/^(?:go|jump) to (?:the )?(.+?) key$/);
  if (match) {
    const name = cleanKeyName(match[1]);
    return name
      ? { type: 'goToDataKey', name, language: 'en' }
      : { type: 'unknown', raw };
  }

  // "What is the value of version" / "value of version" / "what
  // value does version have".
  match =
    text.match(
      /^(?:what is|what's|read|show|tell me)?\s*(?:the )?value of (?:the )?(.+?)(?: key)?$/,
    ) ||
    text.match(/^what value does (?:the )?(.+?)(?: key)? have$/);
  if (match) {
    const name = cleanKeyName(match[1]);
    return name
      ? { type: 'dataKeyValue', name, language: 'en' }
      : { type: 'unknown', raw };
  }

  // Hinglish / Devanagari named forms: "scripts key par jao",
  // "key scripts पर जाओ", "version ki value kya hai",
  // "version की value बताओ".
  match =
    text.match(/^(.+?) key (?:par|pe) (?:jao|le jao)$/) ||
    text.match(/^(.+?) key पर (?:जाओ|ले जाओ)$/) ||
    text.match(/^key (.+?) (?:par jao|पर जाओ)$/);
  if (match) {
    const name = cleanKeyName(match[1]);
    return name
      ? { type: 'goToDataKey', name, language: 'hi' }
      : { type: 'unknown', raw };
  }
  match =
    text.match(/^(.+?) (?:ki|ka) (?:value|वैल्यू) (?:kya hai|batao|sunao)$/) ||
    text.match(/^(.+?) (?:की|का) (?:value|वैल्यू) (?:क्या है|बताओ|सुनाओ)$/);
  if (match) {
    const name = cleanKeyName(match[1]);
    return name
      ? { type: 'dataKeyValue', name, language: 'hi' }
      : { type: 'unknown', raw };
  }
  return undefined;
}
