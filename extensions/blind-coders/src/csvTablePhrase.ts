/**
 * CSV/TSV table voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason docReadPhrase.ts exists). The
 * parser calls this beside the document-reading phrases, before
 * "go to symbol", voice search and the reading phrases, so
 * "next row" is never a search and "read column age" is never
 * read-selection.
 *
 * Exact phrases only. Neighbours keep their intents: "read this
 * line / file", "next error / function / match / paragraph",
 * "go to line 5", "find login in this file" and "what is in
 * this file" match nothing here. English, Hinglish and
 * Devanagari forms live here; asked in Hindi/Hinglish, the
 * answer is spoken back in Hindi (language: 'hi'). Negations
 * are refused outright — a "do not read the next row" must
 * never move the cursor.
 */

import { isPlaceholderArg, ownValue, parseNumber } from './parserHelpers';
import type { Intent } from './parser';
import type { CsvDirection } from './csvTablePure';

type CsvIntent = Extract<
  Intent,
  {
    type:
      | 'csvStats'
      | 'readCsvRow'
      | 'goToCsvRow'
      | 'readCsvColumn'
      | 'findCsvRow';
  }
>;

function rowIntent(
  direction: CsvDirection,
  language: 'en' | 'hi',
): CsvIntent {
  return { type: 'readCsvRow', direction, language };
}

const STATS_EN = new Set([
  'how many rows and columns',
  'how many rows and columns are there',
  'how many rows and columns in this table',
  'how many rows and columns are in this table',
  'how many rows and columns in this file',
  'how many rows are there',
  'how many rows in this table',
  'how many rows in this file',
  'how many columns are there',
  'how many columns in this table',
  'how many columns in this file',
  'table statistics',
  'table stats',
  'describe this table',
  'what columns are there',
  'what are the columns',
  'list columns',
  'list the columns',
  'read the headers',
  'what are the headers',
  'what are the column names',
  'column names',
]);

const STATS_HI = new Set([
  'kitni rows hain',
  'kitne rows hain',
  'kitni rows aur columns hain',
  'kitne rows aur columns hain',
  'is table mein kitni rows hain',
  'is table mein kitni rows aur columns hain',
  'is file mein kitni rows hain',
  'columns batao',
  'column ke naam batao',
  'table ki jaankari batao',
  'कितनी rows हैं',
  'कितने rows हैं',
  'इस table में कितनी rows हैं',
  'इस table में कितनी rows और columns हैं',
  'इस फ़ाइल में कितनी rows हैं',
  'columns बताओ',
  'कॉलम बताओ',
  'कॉलम के नाम बताओ',
]);

const ROW_EN: Record<string, CsvDirection> = {
  'read this row': 'current',
  'read the row': 'current',
  'read row': 'current',
  'read current row': 'current',
  'read the current row': 'current',
  'what is in this row': 'current',
  'this row': 'current',
  'next row': 'next',
  'read next row': 'next',
  'read the next row': 'next',
  'go to next row': 'next',
  'go to the next row': 'next',
  'jump to next row': 'next',
  'previous row': 'previous',
  'prev row': 'previous',
  'read previous row': 'previous',
  'read the previous row': 'previous',
  'read prev row': 'previous',
  'go to previous row': 'previous',
  'go to the previous row': 'previous',
  'jump to previous row': 'previous',
};

const ROW_HI: Record<string, CsvDirection> = {
  'ye row padho': 'current',
  'yeh row padho': 'current',
  'is row ko padho': 'current',
  'row padho': 'current',
  'agli row padho': 'next',
  'agli row': 'next',
  'next row padho': 'next',
  'pichli row padho': 'previous',
  'pichhli row padho': 'previous',
  'pichli row': 'previous',
  'previous row padho': 'previous',
  'यह row पढ़ो': 'current',
  'ये row पढ़ो': 'current',
  'इस row को पढ़ो': 'current',
  'row पढ़ो': 'current',
  'अगली row पढ़ो': 'next',
  'अगली row': 'next',
  'पिछली row पढ़ो': 'previous',
  'पिछली row': 'previous',
};

/** Header row is 0, last data row is -1 (handler resolves it). */
const ROW_EDGES_EN: Record<string, number> = {
  'read the header row': 0,
  'go to the header row': 0,
  'go to header row': 0,
  'header row': 0,
  'read the first row': 1,
  'go to the first row': 1,
  'first row': 1,
  'read the last row': -1,
  'go to the last row': -1,
  'last row': -1,
};

const ROW_EDGES_HI: Record<string, number> = {
  'header row padho': 0,
  'header row par jao': 0,
  'pehli row padho': 1,
  'pehli row par jao': 1,
  'aakhiri row padho': -1,
  'aakhiri row par jao': -1,
  'header row पढ़ो': 0,
  'पहली row पढ़ो': 1,
  'आखिरी row पढ़ो': -1,
};

const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};

/** A spoken column name: unquoted, trimmed, not a placeholder. */
function cleanColumn(raw: string | undefined): string | undefined {
  const name = (raw ?? '').replace(/^[\"']|[\"']$/g, '').trim();
  if (
    !name ||
    isPlaceholderArg(name) ||
    ['column', 'the column', 'row', 'the row', 'this', 'that'].includes(name)
  ) {
    return undefined;
  }
  return name;
}

/** A spoken cell value to find exactly; multi-word is fine. */
function cleanValue(raw: string | undefined): string | undefined {
  const value = (raw ?? '').replace(/^[\"']|[\"']$/g, '').trim();
  if (!value || ['something', 'anything', 'it', 'that'].includes(value)) {
    return undefined;
  }
  return value;
}

function rowNumber(raw: string): number | undefined {
  const ordinal = ownValue(ORDINALS, raw.trim());
  if (ordinal !== undefined) {
    return ordinal;
  }
  const number = parseNumber(raw.trim());
  return number !== undefined && number >= 1 ? number : undefined;
}

export function parseCsvTablePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // A Hindi transcript may end in a danda, which the generic
  // normalizer does not strip.
  const cleaned = text.replace(/[।॥]+$/, '').trim();
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate. Only phrases carrying
  // a row/column/table keyword are claimed here — "do not read
  // this line" still belongs to the reading phrases.
  if (
    /^(?:do not|don't|dont|never)\b.*\b(?:rows?|columns?|table|csv|tsv)\b/.test(
      cleaned,
    ) ||
    (/\bmat\s+(?:padho|jao|dhundho|dhoondho|batao)\b/.test(cleaned) &&
      /\b(?:rows?|columns?|table)\b/.test(cleaned)) ||
    /^(?:nahi|nahin)\b.*\b(?:rows?|columns?|table)\b/.test(cleaned) ||
    /(?:row|कॉलम|टेबल).*मत/.test(cleaned) ||
    /मत.*(?:row|कॉलम)/.test(cleaned)
  ) {
    return { type: 'unknown', raw };
  }

  if (STATS_EN.has(cleaned)) {
    return { type: 'csvStats', language: 'en' };
  }
  if (STATS_HI.has(cleaned)) {
    return { type: 'csvStats', language: 'hi' };
  }
  const rowEn = ownValue(ROW_EN, cleaned);
  if (rowEn) {
    return rowIntent(rowEn, 'en');
  }
  const rowHi = ownValue(ROW_HI, cleaned);
  if (rowHi) {
    return rowIntent(rowHi, 'hi');
  }
  const edgeEn = ownValue(ROW_EDGES_EN, cleaned);
  if (edgeEn !== undefined) {
    return { type: 'goToCsvRow', row: edgeEn, language: 'en' };
  }
  const edgeHi = ownValue(ROW_EDGES_HI, cleaned);
  if (edgeHi !== undefined) {
    return { type: 'goToCsvRow', row: edgeHi, language: 'hi' };
  }

  // Find a row by exact cell value. The column may be several
  // words ("find row where first name is Asha"); the "is" splits
  // column from value. Single-word-column forms cover "which
  // row has city mumbai", where no split word is spoken.
  let match =
    cleaned.match(
      /^find (?:the )?rows? where (?:the )?(.+?) (?:is|equals) (.+)$/,
    ) ||
    cleaned.match(/^which rows? (?:has|have) (\S+) (.+)$/) ||
    cleaned.match(/^find (?:the )?row with (\S+) (.+)$/);
  if (match) {
    const column = cleanColumn(match[1]);
    const value = cleanValue(match[2]);
    return column && value
      ? { type: 'findCsvRow', column, value, language: 'en' }
      : { type: 'unknown', raw };
  }
  match =
    cleaned.match(/^(\S+) (.+?) wali row (?:dhundho|dhoondho|batao)$/) ||
    cleaned.match(
      /^(?:woh|wo) row (?:dhundho|dhoondho) jahan (\S+) (.+?) hai$/,
    ) ||
    cleaned.match(/^वह row (?:ढूंढो|ढूँढो) जहाँ (\S+) (.+?) है$/);
  if (match) {
    const column = cleanColumn(match[1]);
    const value = cleanValue(match[2]);
    return column && value
      ? { type: 'findCsvRow', column, value, language: 'hi' }
      : { type: 'unknown', raw };
  }

  // Go to / read a numbered row ("go to row five", "row ५ पर
  // जाओ"). The word row is required, so "go to line 5" is safe.
  match =
    cleaned.match(/^(?:go|jump) to (?:the )?row (?:number )?(.+)$/) ||
    cleaned.match(/^read row (?:number )?(.+)$/) ||
    cleaned.match(/^row (\d+)$/);
  if (match) {
    const row = rowNumber(match[1]);
    return row !== undefined
      ? { type: 'goToCsvRow', row, language: 'en' }
      : { type: 'unknown', raw };
  }
  match =
    cleaned.match(/^row (?:number )?(.+?) (?:par|pe) (?:jao|le jao)$/) ||
    cleaned.match(/^row (?:number )?(.+?) पर (?:जाओ|ले जाओ)$/);
  if (match) {
    const row = rowNumber(match[1]);
    return row !== undefined
      ? { type: 'goToCsvRow', row, language: 'hi' }
      : { type: 'unknown', raw };
  }

  // Read one column ("read column age", "what is in column
  // name", "read the age column"). The word column is required,
  // so "what is in this file" is safe.
  match =
    cleaned.match(
      /^(?:read|show|list) (?:the )?column (?:named |called )?(.+)$/,
    ) ||
    cleaned.match(/^(?:read|show) (?:the )?(.+?) column$/) ||
    cleaned.match(/^what is in (?:the )?column (?:named |called )?(.+)$/) ||
    cleaned.match(/^what is in (?:the )?(.+?) column$/) ||
    cleaned.match(/^(?:values|what values) in (?:the )?column (.+)$/);
  if (match) {
    const name = cleanColumn(match[1]);
    return name
      ? { type: 'readCsvColumn', name, language: 'en' }
      : { type: 'unknown', raw };
  }
  match =
    cleaned.match(/^column (.+?) (?:padho|batao|sunao)$/) ||
    cleaned.match(/^(.+?) column (?:padho|batao|sunao)$/) ||
    cleaned.match(/^(.+?) column mein kya hai$/) ||
    cleaned.match(/^कॉलम (.+?) (?:पढ़ो|बताओ)$/) ||
    cleaned.match(/^(.+?) कॉलम (?:पढ़ो|बताओ)$/) ||
    cleaned.match(/^(.+?) कॉलम में क्या है$/);
  if (match) {
    const name = cleanColumn(match[1]);
    return name
      ? { type: 'readCsvColumn', name, language: 'hi' }
      : { type: 'unknown', raw };
  }
  return undefined;
}
