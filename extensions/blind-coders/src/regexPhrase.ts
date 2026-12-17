/**
 * Regex-explainer voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason fileFormatPhrase.ts exists). The
 * parser calls this beside the file-format phrases, before the
 * Hindi tables, "go to symbol" and voice search.
 *
 * Exact phrases for the regex at the cursor, plus two captures:
 * "explain regex ^[a-z]+$" dictates the pattern, and "test this
 * regex against abc123" dictates the sample. Captures are read
 * from the raw transcript, not the normalised text, so case
 * survives ("^[A-Z]+$" stays upper-case, a sample "AbC" stays
 * mixed) — normalising lower-cases everything, which would
 * silently change what is being explained or tested. A dictated
 * pattern must contain a regex metacharacter, so "explain regex
 * please" and ordinary sentences are never swallowed as patterns.
 *
 * Neighbours keep their intents: "explain this function / error /
 * code / selection / file" and "test this function" carry no regex
 * keyword and match nothing here, and an explicit AI ask ("explain
 * this regex with ai") is left for the AI phrases. Negations are
 * refused outright. Asked in Hindi/Hinglish, the answer is spoken
 * back in Hindi (language: 'hi').
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this regex',
  'explain the regex',
  'explain regex',
  'explain this regular expression',
  'explain the regular expression',
  'explain regular expression',
  'what does this regex do',
  'what does this regex match',
  'what does this regex mean',
  'what does the regex do',
  'break down this regex',
  'describe this regex',
  'read this regex',
]);

const EXPLAIN_HI = new Set([
  'regex samjhao',
  'is regex ko samjhao',
  'ye regex samjhao',
  'yeh regex kya karta hai',
  'ye regex kya karta hai',
  'is regex ka matlab batao',
  'regex batao',
  'regex padho',
  'रेगेक्स समझाओ',
  'इस रेगेक्स को समझाओ',
  'यह रेगेक्स समझाओ',
  'यह रेगेक्स क्या करता है',
  'इस रेगेक्स का मतलब बताओ',
  'रेगेक्स बताओ',
  'रेगेक्स पढ़ो',
]);

const KEYWORD = /\bregex\b|\bregular expression\b|रेगेक्स/;
const METACHAR = /[\[\]\\^$.*+?(){}|]/;

/**
 * The capture after a spoken prefix, from the raw transcript so
 * case survives. Wake words and a trailing "please" are dropped;
 * a trailing sentence period is dropped only after a character a
 * sentence would end on ($, ], }, )), never after a bare dot that
 * could be part of the pattern.
 */
function captureAfter(raw: string, prefix: RegExp): string | undefined {
  const cleaned = raw
    .trim()
    .replace(/^(?:hey|okay|ok|blind coders|please)[,\s]+/i, '');
  const match = prefix.exec(cleaned);
  if (!match) {
    return undefined;
  }
  let rest = cleaned.slice(match.index + match[0].length).trim();
  rest = rest.replace(/[,.\s]+please$/i, '').trim();
  if (/[$\]})]\.$/.test(rest)) {
    rest = rest.slice(0, -1);
  }
  return rest.length > 0 ? rest : undefined;
}

export function parseRegexPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  // An explicit AI ask belongs to the AI phrases, not here: this
  // explainer is deterministic and offline, and must not hijack a
  // request for the model.
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. A dictated pattern that
  // merely contains "mat" as text ("explain regex ^mat$") is not a
  // negation — the Hindi forms must sit where a negation sits.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\bregex (?:mat|nahi|nahin) (?:samjhao|batao|padho|test karo)\b/.test(text) ||
    (/रेगेक्स/.test(text) && /मत/.test(text) && !METACHAR.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainRegex', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainRegex', language: 'hi' };
  }

  // "test regex <pattern> against <sample>" — dictated pattern and
  // sample. Checked before the cursor form so the pattern capture
  // is not mistaken for part of a sample.
  const dictatedTest =
    /^test (?:the )?regex (.+?) against (.+)$/.exec(text);
  if (dictatedTest && METACHAR.test(dictatedTest[1])) {
    const captured = captureAfter(
      raw,
      /^test (?:the )?regex\s+/i,
    );
    const splitAt = captured?.toLowerCase().indexOf(' against ') ?? -1;
    if (captured && splitAt > 0) {
      return {
        type: 'testRegex',
        pattern: captured.slice(0, splitAt).trim(),
        sample: captured.slice(splitAt + ' against '.length).trim(),
        language: 'en',
      };
    }
    return {
      type: 'testRegex',
      pattern: dictatedTest[1].trim(),
      sample: dictatedTest[2].trim(),
      language: 'en',
    };
  }

  // "test this regex against <sample>" / "does this regex match
  // <sample>" — the regex at the cursor, dictated sample.
  const cursorTest =
    /^(?:test (?:this|the) regex against|does (?:this|the) regex match|check (?:this|the) regex against) (.+)$/.exec(
      text,
    );
  if (cursorTest) {
    const sample =
      captureAfter(
        raw,
        /^(?:test (?:this|the) regex against|does (?:this|the) regex match|check (?:this|the) regex against)\s+/i,
      ) ?? cursorTest[1].trim();
    return { type: 'testRegex', sample, language: 'en' };
  }

  // Hindi/Hinglish test: "is regex ko <sample> par test karo",
  // "regex ko <sample> se test karo", "इस रेगेक्स को <sample> पर
  // टेस्ट करो". The sample keeps its case from the raw transcript.
  const hindiTest =
    /^(?:is |ye |yeh )?regex ko (.+?) (?:par|se) test karo$/.exec(text) ??
    /^इस रेगेक्स को (.+?) पर (?:टेस्ट|test) करो$/.exec(text);
  if (hindiTest) {
    const captured =
      captureAfter(raw, /^(?:is |ye |yeh )?regex ko\s+/i) ??
      captureAfter(raw, /^इस रेगेक्स को\s+/);
    const sample = captured
      ? captured.replace(/\s+(?:par|se) test karo$/i, '')
          .replace(/\s+पर (?:टेस्ट|test) करो$/, '')
          .trim()
      : hindiTest[1].trim();
    if (sample) {
      return { type: 'testRegex', sample, language: 'hi' };
    }
  }

  // "explain regex <pattern>" — dictated pattern. Must carry a
  // metacharacter, so a stray sentence is never read as a pattern.
  const dictated =
    /^explain (?:the )?regex (.+)$/.exec(text) ??
    /^explain (?:the )?regular expression (.+)$/.exec(text);
  if (dictated && METACHAR.test(dictated[1])) {
    const pattern =
      captureAfter(raw, /^explain (?:the )?(?:regex|regular expression)\s+/i) ??
      dictated[1].trim();
    return { type: 'explainRegex', pattern, language: 'en' };
  }
  const dictatedHi = /^regex samjhao (.+)$/.exec(text);
  if (dictatedHi && METACHAR.test(dictatedHi[1])) {
    const pattern =
      captureAfter(raw, /^regex samjhao\s+/i) ?? dictatedHi[1].trim();
    return { type: 'explainRegex', pattern, language: 'hi' };
  }

  return undefined;
}
