/**
 * Fold/unfold voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function is at
 * TypeScript's control-flow-analysis size limit (TS2563), the same
 * reason summaryPhrase.ts and taskPhrase.ts exist. The parser calls
 * this helper beside the workspace-summary phrases, before the Hindi
 * exact-phrase tables, so "इस फंक्शन को खोलो" is an unfold and never
 * an open-file guess.
 *
 * Scopes: this function (optionally named — "fold function login",
 * "login function fold karo"), this block, everything, or the region
 * at the cursor ("fold", "fold this"). Plus toggle and the spoken
 * list ("what is folded?"). Hindi and Hinglish asks carry
 * language:'hi' so the answer is spoken back in Hindi, like the
 * project summary. A negated ask ("do not fold this function",
 * "function mat fold karo") matches nothing and falls through to
 * unknown instead of folding anyway; a bare noun ("fold the laundry")
 * is not a command either — only code scopes fold.
 */

import type { Intent } from './parser';
import type { FoldScope } from './foldPure';

type FoldAction = 'fold' | 'unfold';

function intent(
  action: FoldAction,
  scope: FoldScope,
  language: 'en' | 'hi',
  name?: string,
): Intent {
  const base = name ? { scope, name, language } : { scope, language };
  return action === 'fold'
    ? { type: 'foldCode', ...base }
    : { type: 'unfoldCode', ...base };
}

/** Names that are really "this one", not a function to look up. */
const PLACEHOLDER_NAMES = new Set([
  'this',
  'the',
  'it',
  'that',
  'current',
  'ye',
  'yeh',
  'is',
  'iss',
  'यह',
  'इस',
  'इसे',
]);

function usableName(raw: string | undefined): string | undefined {
  const name = (raw ?? '').replace(/^[\"']|[\"']$/g, '').trim();
  if (!name || PLACEHOLDER_NAMES.has(name)) {
    return undefined;
  }
  return name;
}

const LIST_PHRASES_EN = new Set([
  'list folded regions',
  'list folded',
  'list folds',
  'show folded regions',
  'show folds',
  'what is folded',
  "what's folded",
  'which regions are folded',
  'what regions are folded',
  'folded regions',
  'how many folded regions',
  'how many regions are folded',
  'how many folds',
]);

const LIST_PHRASES_HI = new Set([
  'क्या फोल्ड है',
  'कौन से हिस्से फोल्ड हैं',
  'फोल्ड किए हुए हिस्से बताओ',
  'फोल्ड की सूची',
  'फोल्ड सूची',
  'कितने हिस्से फोल्ड हैं',
  'kya fold hai',
  'kaun se hisse fold hain',
  'folded regions batao',
  'folded list batao',
  'fold ki suchi',
  'fold ki soochi',
  'kitne hisse fold hain',
]);

export function parseFoldPhrase(text: string, raw: string): Intent | undefined {
  // Negation first: never fold on a "do not".
  if (
    /^(?:do not|don't|dont|never|mat|nahin|nahi)\b.*\b(?:fold|unfold|collapse|expand)\b/.test(
      text,
    ) ||
    /\bmat\s+(?:fold|unfold)\b/.test(text) ||
    /^(?:फोल्ड|अनफोल्ड) मत/.test(text) ||
    /(?:फोल्ड|अनफोल्ड) मत करो$/.test(text)
  ) {
    return { type: 'unknown', raw };
  }

  if (LIST_PHRASES_EN.has(text)) {
    return { type: 'listFoldedRegions', language: 'en' };
  }
  if (LIST_PHRASES_HI.has(text)) {
    return { type: 'listFoldedRegions', language: 'hi' };
  }

  // Toggle, in all three spellings.
  if (
    text === 'toggle fold' ||
    text === 'toggle folding' ||
    text === 'fold or unfold this' ||
    text === 'toggle this fold'
  ) {
    return { type: 'toggleFold', language: 'en' };
  }
  if (
    text === 'फोल्ड टॉगल करो' ||
    text === 'fold toggle karo' ||
    text === 'toggle fold karo'
  ) {
    return { type: 'toggleFold', language: 'hi' };
  }

  // --- Hindi / Hinglish -------------------------------------------------
  // Named function first ("login फंक्शन फोल्ड करो", "function login
  // fold karo"), then the scoped exact shapes.
  const hindiNamed =
    text.match(/^(.+?) (?:फंक्शन|फ़ंक्शन) (फोल्ड|अनफोल्ड) करो$/) ||
    text.match(/^(?:फंक्शन|फ़ंक्शन) (.+?) (फोल्ड|अनफोल्ड) करो$/) ||
    text.match(/^(.+?) function (fold|unfold) karo$/) ||
    text.match(/^function (.+?) (fold|unfold) karo$/);
  if (hindiNamed) {
    const name = usableName(hindiNamed[1]);
    const action: FoldAction =
      hindiNamed[2] === 'फोल्ड' || hindiNamed[2] === 'fold' ? 'fold' : 'unfold';
    return intent(action, 'function', 'hi', name);
  }

  const hindiScoped: [RegExp, FoldAction, FoldScope][] = [
    [/^(?:इस|यह|ये)?\s*(?:फंक्शन|फ़ंक्शन)(?:\s+को)?\s+(?:फोल्ड करो|समेटो)$/, 'fold', 'function'],
    [/^(?:इस|यह|ये)?\s*(?:फंक्शन|फ़ंक्शन)(?:\s+को)?\s+(?:अनफोल्ड करो|फोल्ड खोलो|खोलो|फैलाओ)$/, 'unfold', 'function'],
    [/^(?:इस|यह|ये)?\s*ब्लॉक(?:\s+को)?\s+(?:फोल्ड करो|समेटो)$/, 'fold', 'block'],
    [/^(?:इस|यह|ये)?\s*ब्लॉक(?:\s+को)?\s+(?:अनफोल्ड करो|फोल्ड खोलो|खोलो|फैलाओ)$/, 'unfold', 'block'],
    [/^(?:सब|सारा कोड|सभी फंक्शन|सारे फंक्शन|सब कुछ)\s+(?:फोल्ड करो|समेटो)$/, 'fold', 'all'],
    [/^(?:सब|सारा कोड|सभी फंक्शन|सारे फंक्शन|सब कुछ)\s+(?:अनफोल्ड करो|खोलो|फैलाओ)$/, 'unfold', 'all'],
    [/^(?:इसे|यह|ये)?\s*(?:फोल्ड करो|समेटो)$/, 'fold', 'here'],
    [/^(?:इसे|यह|ये)?\s*(?:अनफोल्ड करो|फोल्ड खोलो|फैलाओ)$/, 'unfold', 'here'],
    [/^(?:is|ye|yeh)?\s*function(?:\s+ko)?\s+(?:fold karo|sameto)$/, 'fold', 'function'],
    [/^(?:is|ye|yeh)?\s*function(?:\s+ko)?\s+(?:unfold karo|fold kholo|kholo|failao)$/, 'unfold', 'function'],
    [/^(?:is|ye|yeh)?\s*block(?:\s+ko)?\s+(?:fold karo|sameto)$/, 'fold', 'block'],
    [/^(?:is|ye|yeh)?\s*block(?:\s+ko)?\s+(?:unfold karo|fold kholo|kholo|failao)$/, 'unfold', 'block'],
    [/^(?:sab|saara code|sara code|sab kuch|all|saare function|sabhi function)\s+(?:fold karo|sameto)$/, 'fold', 'all'],
    [/^(?:sab|saara code|sara code|sab kuch|all|saare function|sabhi function)\s+(?:unfold karo|kholo|failao)$/, 'unfold', 'all'],
    [/^(?:ise|ye|yeh)?\s*(?:fold karo|sameto)$/, 'fold', 'here'],
    [/^(?:ise|ye|yeh)?\s*(?:unfold karo|fold kholo|failao)$/, 'unfold', 'here'],
  ];
  for (const [pattern, action, scope] of hindiScoped) {
    if (pattern.test(text)) {
      return intent(action, scope, 'hi');
    }
  }

  // --- English ----------------------------------------------------------
  // Named function: "fold function login" / "fold the login function".
  const named =
    text.match(/^(fold|unfold|collapse|expand) (?:the )?function (.+)$/) ||
    text.match(/^(fold|unfold|collapse|expand) (?:the )?(.+?) function$/);
  if (named) {
    const action: FoldAction =
      named[1] === 'fold' || named[1] === 'collapse' ? 'fold' : 'unfold';
    const name = usableName(named[2]);
    // "fold the function" / "fold this function" name nothing: the
    // function at the cursor. A placeholder never becomes a lookup.
    return intent(action, 'function', 'en', name);
  }

  const englishScoped: [RegExp, FoldAction, FoldScope][] = [
    [/^(?:fold|collapse) (?:this |the |current )?function$/, 'fold', 'function'],
    [/^(?:unfold|expand) (?:this |the |current )?function$/, 'unfold', 'function'],
    [/^(?:fold|collapse) (?:this |the |current )?block$/, 'fold', 'block'],
    [/^(?:unfold|expand) (?:this |the |current )?block$/, 'unfold', 'block'],
    [
      /^(?:fold|collapse) (?:all|everything|all regions|all functions|all blocks|the whole file|this file)$/,
      'fold',
      'all',
    ],
    [
      /^(?:unfold|expand) (?:all|everything|all regions|all functions|all blocks|the whole file|this file)$/,
      'unfold',
      'all',
    ],
    [/^(?:fold|collapse)(?: this| here| this region| the region)?$/, 'fold', 'here'],
    [/^(?:unfold|expand)(?: this| here| this region| the region)?$/, 'unfold', 'here'],
  ];
  for (const [pattern, action, scope] of englishScoped) {
    if (pattern.test(text)) {
      return intent(action, scope, 'en');
    }
  }

  return undefined;
}
