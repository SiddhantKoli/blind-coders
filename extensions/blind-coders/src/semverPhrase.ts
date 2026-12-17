/**
 * Semver range reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason cronPhrase.ts exists). The
 * parser calls this beside the cron phrases, before the Hindi
 * tables and the AI explain phrases.
 *
 * Exact phrases for the range at the cursor ("explain this
 * version range", "what is the latest allowed version"), plus
 * dictated captures: a version to check ("does version 1.5.0
 * satisfy this range", "is 2.0.0 allowed by ^1.2.3") and a range
 * to explain ("explain version range caret 1.2.3"). A capture is
 * only claimed when every token is version/range-shaped — digits,
 * dots, ^ ~ < > = *, x, or simple spoken forms ("one point five
 * point zero", "greater than or equal to 1 less than 2") — so an
 * ordinary sentence is never swallowed. A range-shaped but
 * invalid capture is claimed so the handler can refuse it by
 * name. A dictated partial version ("1.5") is padded to 1.5.0.
 *
 * Neighbours keep their intents: "list dependencies", "check for
 * outdated packages", "what is the latest version" (no "allowed"
 * or range named), "convert this number" and "explain this
 * function" match nothing here, and an explicit AI ask is left
 * for the AI phrases. Negations are refused outright. Asked in
 * Hindi or Hinglish, the answer is spoken back in Hindi.
 */

import { parseRange } from './semverPure';
import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this version range',
  'explain the version range',
  'explain version range',
  'explain this range',
  'what does this version range mean',
  'what does this range mean',
  'what versions does this allow',
  'which versions does this allow',
  'what versions are allowed by this range',
  'describe this version range',
  'read this version range',
  'version range at cursor',
  'version range at the cursor',
]);

const LATEST_EN = new Set([
  'what is the latest allowed version',
  'what is the highest allowed version',
  'what is the latest version this range allows',
  'what is the highest version this range allows',
  'what is the latest version allowed by this range',
  'latest allowed version',
  'highest allowed version',
]);

const EXPLAIN_HI = new Set([
  'version range samjhao',
  'yeh version range samjhao',
  'ye version range samjhao',
  'is version range ko samjhao',
  'is range ka matlab batao',
  'yeh range kya allow karta hai',
  'range samjhao',
  'version range batao',
  'वर्जन रेंज समझाओ',
  'यह वर्जन रेंज समझाओ',
  'इस रेंज का मतलब बताओ',
  'रेंज समझाओ',
]);

const LATEST_HI = new Set([
  'is range mein sabse latest version kya hai',
  'is range mein sabse latest version kaunsa hai',
  'is range mein sabse upar wala version kya hai',
  'sabse latest allowed version kya hai',
  'इस रेंज में सबसे latest version क्या है',
  'इस रेंज में सबसे ऊपर वाला version क्या है',
]);

const KEYWORD = /\bversion\b|\brange\b|\bsemver\b|वर्जन|रेंज/;

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};

/**
 * A dictated version: "1.5.0", "1.5", "one point five point
 * zero", "1.5.0-beta.1", "1.5.0 beta 1". Partial versions pad
 * with zeros. Undefined when not exactly version-shaped.
 */
export function dictatedVersion(text: string): string | undefined {
  const spoken = text
    .trim()
    .replace(
      /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/g,
      (word) => String(NUMBER_WORDS[word]),
    )
    .replace(/\bpoint\b/g, '.')
    .replace(/\s*\.\s*/g, '.')
    .replace(/\s+/g, ' ');
  const words = spoken.split(' ');
  const converted = words.map((word) =>
    word in NUMBER_WORDS ? String(NUMBER_WORDS[word]) : word,
  );
  // "1.5.0 beta 1" -> "1.5.0-beta.1"; "1.5.0-beta 1" likewise.
  let joined = converted.join(' ');
  joined = joined.replace(
    /^(\d+(?:\.\d+){0,2})[ -](alpha|beta|rc|pre|preview|next|canary|dev)(?:[ .](\d+))?$/,
    (_all, base: string, tag: string, num?: string) =>
      `${base}-${tag}${num ? `.${num}` : ''}`,
  );
  const match =
    /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[0-9a-z.-]+)?(\+[0-9a-z.-]+)?$/.exec(
      joined,
    );
  if (!match) {
    return undefined;
  }
  return `${match[1]}.${match[2] ?? '0'}.${match[3] ?? '0'}${match[4] ?? ''}${match[5] ?? ''}`;
}

const RANGE_TOKEN =
  /^(?:\^|~|>=|<=|==|>|<|=)?v?\d+(?:\.(?:\d+|[x*])){0,2}(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$|^(?:\^|~|>=|<=|==|>|<|=)?[*x]$|^\|\|$/;

/**
 * A dictated range: "^1.2.3", "caret 1.2.3", "tilde 1.2",
 * "greater than or equal to 1 less than 2", "1.x", "star",
 * "1.2.3 hyphen 2.3.4", "^1.2.3 or ^2.0.0". Only claimed when
 * every token converts to a range-shaped token; validity itself
 * is semverPure's job, so an invalid-but-shaped range is passed
 * through for a spoken refusal.
 */
export function dictatedRange(text: string): string | undefined {
  let spoken = ` ${text.trim()} `;
  spoken = spoken
    .replace(/\bgreater than or equal to\b/g, '>=')
    .replace(/\bless than or equal to\b/g, '<=')
    .replace(/\bgreater than\b/g, '>')
    .replace(/\bless than\b/g, '<')
    .replace(/\bcaret\b/g, '^')
    .replace(/\btilde\b/g, '~')
    .replace(/\b(?:star|asterisk)\b/g, '*')
    .replace(/\b(?:hyphen|dash)\b/g, '-')
    .replace(/\bor\b/g, '||')
    .replace(/\bpoint\b/g, '.')
    .replace(/\s*\.\s*/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
  // Glue a spoken operator to its version: "^ 1.2.3" -> "^1.2.3".
  spoken = spoken.replace(/(>=|<=|==|>|<|=|\^|~)\s+(?=[\dvx*])/g, '$1');
  const tokens = spoken.split(' ').map((token) =>
    token in NUMBER_WORDS ? String(NUMBER_WORDS[token]) : token,
  );
  if (tokens.length === 0 || tokens.some((token) => token === '')) {
    return undefined;
  }
  // A bare "-" is the hyphen-range joiner, valid between versions.
  const shaped = tokens.every(
    (token, index) =>
      RANGE_TOKEN.test(token) ||
      (token === '-' && index > 0 && index < tokens.length - 1),
  );
  if (!shaped) {
    return undefined;
  }
  const range = tokens.join(' ');
  // Shape alone is not enough for a bare number sentence: a
  // dictated range must either parse, or at least carry a range
  // marker so "explain version range 5" stays a refusal about
  // the range, while stray numbers are never claimed.
  if (!parseRange(range).ok && !/[\^~<>=*x|-]/.test(range)) {
    return undefined;
  }
  return range;
}

export function parseSemverPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // "is 2.0.0 allowed by ^1.2.3" names no keyword, but the
  // range marker after "allowed by" / "satisfy" is unmistakable.
  if (
    !KEYWORD.test(text) &&
    !/^(?:is|does|will) .+ (?:allowed by|satisfy|match) (?:range )?[^ ]*[\^~<>=*]/.test(
      text,
    )
  ) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\b(?:range|version) (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(text) ||
    ((/रेंज/.test(text) || /वर्जन/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainVersionRange', language: 'en' };
  }
  if (LATEST_EN.has(text)) {
    return { type: 'latestAllowedVersion', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainVersionRange', language: 'hi' };
  }
  if (LATEST_HI.has(text)) {
    return { type: 'latestAllowedVersion', language: 'hi' };
  }

  // Check a dictated version against the range at the cursor:
  // "does version 1.5.0 satisfy this range", "is 1.5.0 allowed".
  const checkCursor =
    /^(?:does|will) (?:version )?(.+?) (?:satisfy|match) (?:this|the) (?:version )?range$/.exec(
      text,
    ) ??
    /^is (?:version )?(.+?) allowed (?:by|in) (?:this|the) (?:version )?range$/.exec(
      text,
    ) ??
    /^is (?:version )?(.+?) allowed$/.exec(text);
  if (checkCursor) {
    const version = dictatedVersion(checkCursor[1]);
    if (version) {
      return { type: 'checkVersionRange', version, language: 'en' };
    }
    return undefined;
  }
  // Hindi check against the cursor range.
  const checkHi =
    /^kya (?:version )?(.+?) is (?:version )?range (?:mein|me) (?:chalega|allowed hai|chalegi)$/.exec(
      text,
    ) ??
    /^(?:version )?(.+?) is (?:version )?range (?:mein|me) allowed hai kya$/.exec(
      text,
    );
  if (checkHi) {
    const version = dictatedVersion(checkHi[1]);
    if (version) {
      return { type: 'checkVersionRange', version, language: 'hi' };
    }
    return undefined;
  }
  // Check a dictated version against a dictated range:
  // "is 2.0.0 allowed by ^1.2.3", "does version 1.5.0 satisfy
  // caret 1.2.3". The range tail must convert range-shaped.
  const checkDictated =
    /^is (?:version )?(.+?) allowed by (?:range )?(.+)$/.exec(text) ??
    /^(?:does|will) (?:version )?(.+?) (?:satisfy|match) (?:range )?(.+)$/.exec(
      text,
    );
  if (checkDictated) {
    const version = dictatedVersion(checkDictated[1]);
    const range = dictatedRange(checkDictated[2]);
    if (version && range) {
      return { type: 'checkVersionRange', version, range, language: 'en' };
    }
    return undefined;
  }
  // Explain a dictated range: "explain version range ^1.2.3",
  // "version range samjhao caret 1.2.3".
  const explainDictated =
    /^explain (?:the )?(?:version )?range (.+)$/.exec(text);
  if (explainDictated) {
    const range = dictatedRange(explainDictated[1]);
    if (range) {
      return { type: 'explainVersionRange', range, language: 'en' };
    }
    return undefined;
  }
  const explainHi = /^version range samjhao (.+)$/.exec(text);
  if (explainHi) {
    const range = dictatedRange(explainHi[1]);
    if (range) {
      return { type: 'explainVersionRange', range, language: 'hi' };
    }
  }
  return undefined;
}
