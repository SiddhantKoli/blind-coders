/**
 * Cron-explainer voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason regexPhrase.ts exists). The
 * parser calls this beside the regex and colour phrases, before
 * the Hindi tables and the AI explain phrases.
 *
 * Exact phrases for the cron at the cursor, plus dictated captures:
 * "explain cron 0 9 * * 1-5" and "when does cron 0 9 * * 1-5 run
 * next". A dictated capture is only claimed when it converts to
 * exactly five cron-shaped fields (or an @alias) — digits, stars,
 * ranges, steps, names, and simple spoken forms ("zero nine star
 * star monday to friday") — so an ordinary sentence after "cron"
 * is never swallowed. Range and value checking is cronPure's job;
 * an out-of-range dictated field gets a spoken refusal naming it.
 *
 * Neighbours keep their intents: "explain this regex / function /
 * error" carry no cron keyword and match nothing here, and an
 * explicit AI ask ("explain this cron with ai") is left for the AI
 * phrases. Negations are refused outright. Asked in Hindi or
 * Hinglish, the answer is spoken back in Hindi (language: 'hi').
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this cron',
  'explain the cron',
  'explain cron',
  'explain this cron expression',
  'explain this cron schedule',
  'explain this crontab',
  'what does this cron do',
  'what does this cron mean',
  'what does the cron do',
  'describe this cron',
  'read this cron',
  'cron at cursor',
  'cron at the cursor',
]);

const NEXT_EN = new Set([
  'when does this cron run next',
  'when will this cron run next',
  'when does this cron run',
  'when will this cron run',
  'when is the next cron run',
  'next runs of this cron',
  'next cron runs',
  'show next cron runs',
  'cron next runs',
]);

const EXPLAIN_HI = new Set([
  'cron samjhao',
  'is cron ko samjhao',
  'ye cron samjhao',
  'yeh cron samjhao',
  'yeh cron kya karta hai',
  'ye cron kya karta hai',
  'is cron ka matlab batao',
  'cron batao',
  'cron padho',
  'क्रॉन समझाओ',
  'इस क्रॉन को समझाओ',
  'यह क्रॉन समझाओ',
  'यह क्रॉन क्या करता है',
  'इस क्रॉन का मतलब बताओ',
  'क्रॉन बताओ',
  'क्रॉन पढ़ो',
]);

const NEXT_HI = new Set([
  'yeh cron agli baar kab chalega',
  'ye cron agli baar kab chalega',
  'cron agli baar kab chalega',
  'is cron ke agle run batao',
  'cron ke agle run batao',
  'yeh cron kab chalega',
  'cron kab chalega',
  'यह क्रॉन अगली बार कब चलेगा',
  'क्रॉन अगली बार कब चलेगा',
  'इस क्रॉन के अगले run बताओ',
  'क्रॉन कब चलेगा',
]);

const KEYWORD = /\bcron\b|\bcrontab\b|क्रॉन/;

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50,
};
const NAME_WORDS = new Set([
  'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep',
  'oct', 'nov', 'dec', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat',
  'january', 'february', 'march', 'april', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'sunday', 'monday',
  'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
]);
const FIELD_SHAPE = /^[0-9a-z*][0-9a-z*,/-]*$/;

/**
 * Convert a dictated cron tail to an expression, or undefined when
 * it is not exactly five cron-shaped fields (or one @alias).
 * Spoken forms: "star"/"asterisk" for *, number words ("zero",
 * "twenty five"), "monday to friday" / "1 to 5" for a range,
 * "every fifteen" is NOT converted — a step needs its field, and
 * guessing which field would misread the schedule.
 */
export function dictatedCron(tail: string): string | undefined {
  const text = tail.trim().replace(/[.!?]+$/, '');
  if (/^@(hourly|daily|weekly|monthly|yearly|reboot)$/.test(text)) {
    return text;
  }
  const words = text.split(/\s+/);
  const fields: string[] = [];
  let index = 0;
  const readValue = (): string | undefined => {
    const word = words[index];
    if (word === undefined) {
      return undefined;
    }
    if (word === 'star' || word === 'asterisk' || word === '*') {
      index += 1;
      return '*';
    }
    if (/^[0-9]+$/.test(word) || NAME_WORDS.has(word)) {
      index += 1;
      return word;
    }
    if (word in NUMBER_WORDS) {
      let value = NUMBER_WORDS[word];
      index += 1;
      // "twenty five": a tens word followed by a unit word.
      if (
        value >= 20 &&
        value % 10 === 0 &&
        words[index] !== undefined &&
        NUMBER_WORDS[words[index]] !== undefined &&
        NUMBER_WORDS[words[index]] < 10 &&
        NUMBER_WORDS[words[index]] > 0
      ) {
        value += NUMBER_WORDS[words[index]];
        index += 1;
      }
      return String(value);
    }
    // Already-written field with punctuation: "1-5", "*/15", "1,15".
    if (FIELD_SHAPE.test(word) && /[0-9*]/.test(word)) {
      index += 1;
      return word;
    }
    return undefined;
  };
  while (index < words.length) {
    const first = readValue();
    if (first === undefined) {
      return undefined;
    }
    let field = first;
    // "1 to 5" / "monday through friday" joins into one range field.
    if (
      (words[index] === 'to' || words[index] === 'through') &&
      first !== '*'
    ) {
      index += 1;
      const second = readValue();
      if (second === undefined || second === '*') {
        return undefined;
      }
      field = `${first}-${second}`;
    }
    fields.push(field);
  }
  if (fields.length !== 5 || !fields.every((f) => FIELD_SHAPE.test(f))) {
    return undefined;
  }
  return fields.join(' ');
}

export function parseCronPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  // An explicit AI ask belongs to the AI phrases, not here.
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\bcron (?:mat|nahi|nahin) (?:samjhao|batao|padho)\b/.test(text) ||
    (/क्रॉन/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainCron', language: 'en' };
  }
  if (NEXT_EN.has(text)) {
    return { type: 'cronNextRuns', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainCron', language: 'hi' };
  }
  if (NEXT_HI.has(text)) {
    return { type: 'cronNextRuns', language: 'hi' };
  }

  // Dictated next-runs: "when does cron 0 9 * * 1-5 run next".
  const dictatedNext =
    /^when (?:does|will) cron (.+?) run(?: next)?$/.exec(text) ??
    /^next runs of cron (.+)$/.exec(text);
  if (dictatedNext) {
    const expression = dictatedCron(dictatedNext[1]);
    if (expression) {
      return { type: 'cronNextRuns', expression, language: 'en' };
    }
    return undefined;
  }
  // Dictated explain: "explain cron 0 9 * * 1-5", Hindi tail form
  // "cron samjhao 0 9 * * 1-5".
  const dictatedExplain =
    /^explain (?:the )?cron (.+)$/.exec(text);
  if (dictatedExplain) {
    const expression = dictatedCron(dictatedExplain[1]);
    if (expression) {
      return { type: 'explainCron', expression, language: 'en' };
    }
    return undefined;
  }
  const dictatedHi = /^cron samjhao (.+)$/.exec(text);
  if (dictatedHi) {
    const expression = dictatedCron(dictatedHi[1]);
    if (expression) {
      return { type: 'explainCron', expression, language: 'hi' };
    }
  }
  return undefined;
}
