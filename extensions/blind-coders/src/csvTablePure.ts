/**
 * CSV/TSV table reading — pure TypeScript, no VS Code dependency
 * (loop 15, FEATURE AH).
 *
 * A table read aloud line by line is a stream of commas; this
 * module parses it as a table instead: the first record is the
 * header, data rows are numbered from 1, and a row is spoken as
 * header: value pairs ("Row 2 of 5: name: Asha; age: 30; city:
 * empty"). The delimiter is sniffed (comma, tab or semicolon),
 * quoted fields may carry the delimiter, escaped quotes ("") and
 * embedded newlines, ragged rows are announced instead of being
 * silently padded, and a huge file is read only up to a cap with
 * the partial answer said out loud.
 */

export type CsvLanguage = 'en' | 'hi';
export type CsvDirection = 'current' | 'next' | 'previous';
export type CsvDelimiter = ',' | '\t' | ';';

export interface CsvRow {
  cells: string[];
  /** 0-based first/last physical line the record spans. */
  startLine: number;
  endLine: number;
  /** Offset of the record's first character in the source text. */
  startOffset: number;
}

export interface CsvTable {
  delimiter: CsvDelimiter;
  /** Header names as written (may be empty or duplicated). */
  headers: string[];
  headerRow: CsvRow;
  /** Data rows only; data row 1 is rows[0]. */
  rows: CsvRow[];
  /** Data rows whose cell count differs from the header's. */
  raggedRows: number[];
  /** True when the cap stopped the read before the file ended. */
  truncated: boolean;
  /** True when a quoted field never closed before end of file. */
  unterminatedQuote: boolean;
}

/** Records (header + data) read before a huge file is capped. */
export const MAX_CSV_ROWS = 5000;
/** Characters scanned before a huge file is capped. */
export const MAX_CSV_CHARS = 2_000_000;
/** Column values spoken before the rest are only counted. */
export const MAX_CSV_VALUES_SPOKEN = 20;
/** Header:value pairs spoken for one very wide row. */
export const MAX_CSV_PAIRS_SPOKEN = 20;
/** Matching rows named by a find before the rest are counted. */
export const MAX_CSV_MATCHES_SPOKEN = 10;

/**
 * Is this file a table we read? Extension first (.csv/.tsv), then
 * a language id that says so. Anything else is refused by name —
 * a comma-heavy code file is never guessed into a table.
 */
export function detectCsvKind(
  fileName: string,
  languageId: string | undefined,
): 'csv' | 'tsv' | undefined {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (ext === 'csv' || ext === 'tsv') {
    return ext;
  }
  const lang = (languageId ?? '').toLowerCase();
  if (lang === 'csv' || lang === 'tsv') {
    return lang;
  }
  return undefined;
}

interface RawRecord {
  cells: string[];
  startLine: number;
  endLine: number;
  startOffset: number;
}

interface ScanResult {
  records: RawRecord[];
  truncated: boolean;
  unterminatedQuote: boolean;
}

/**
 * RFC-4180-style scan with one delimiter. A quote opens a quoted
 * field only at the start of a field (leading spaces forgiven);
 * inside quotes, "" is one quote and newlines are data (counted
 * for line numbers). Blank lines are skipped; a line of bare
 * delimiters is a real row of empty cells.
 */
function scanRecords(
  text: string,
  delimiter: CsvDelimiter,
  maxRecords: number,
  maxChars: number,
): ScanResult {
  const records: RawRecord[] = [];
  let truncated = false;
  let unterminatedQuote = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; // BOM
  const limit = Math.min(text.length, maxChars);
  let line = 0;
  while (i < limit) {
    // Skip blank lines (but keep counting them).
    if (text[i] === '\n') {
      i++;
      line++;
      continue;
    }
    if (text[i] === '\r') {
      i += text[i + 1] === '\n' ? 2 : 1;
      line++;
      continue;
    }
    if (records.length >= maxRecords) {
      truncated = true;
      break;
    }
    const startLine = line;
    const startOffset = i;
    const cells: string[] = [];
    let field = '';
    let fieldQuoted = false;
    let fieldStarted = false;
    let recordDone = false;
    while (i < limit && !recordDone) {
      const ch = text[i];
      if (!fieldStarted && (ch === ' ' || ch === '\t') && delimiter !== '\t') {
        // Spaces before a quote or value: held only if no quote
        // follows (unquoted fields are trimmed anyway).
        i++;
        continue;
      }
      if (!fieldStarted && ch === '"') {
        fieldStarted = true;
        fieldQuoted = true;
        i++;
        let closed = false;
        while (i < limit) {
          const q = text[i];
          if (q === '"') {
            if (text[i + 1] === '"') {
              field += '"';
              i += 2;
            } else {
              i++;
              closed = true;
              break;
            }
          } else {
            if (q === '\n') {
              line++;
            } else if (q === '\r' && text[i + 1] !== '\n') {
              line++;
            }
            field += q;
            i++;
          }
        }
        if (!closed) {
          unterminatedQuote = true;
        }
        // Anything between the closing quote and the delimiter
        // (spaces, stray text) is appended, trimmed later.
        while (i < limit && text[i] !== delimiter && text[i] !== '\n' && text[i] !== '\r') {
          field += text[i];
          i++;
        }
        continue;
      }
      if (ch === delimiter) {
        cells.push(fieldQuoted ? field : field.trim());
        field = '';
        fieldQuoted = false;
        fieldStarted = false;
        i++;
        continue;
      }
      if (ch === '\n' || ch === '\r') {
        i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
        line++;
        recordDone = true;
        continue;
      }
      fieldStarted = true;
      field += ch;
      i++;
    }
    cells.push(fieldQuoted ? field : field.trim());
    // A record that is one empty cell is a blank line in disguise
    // (spaces only); a quoted "" is a real single empty cell only
    // when it is the whole file's shape — keep it simple and skip
    // only when nothing was quoted and there is no delimiter.
    if (cells.length === 1 && cells[0] === '' && !fieldQuoted) {
      continue;
    }
    records.push({ cells, startLine, endLine: line === startLine ? line : line - (recordDone ? 1 : 0), startOffset });
    if (i >= limit && limit < text.length) {
      truncated = true;
    }
  }
  if (limit < text.length && text.slice(limit).trim() !== '') {
    truncated = true;
  }
  return { records, truncated, unterminatedQuote };
}

/**
 * Pick the delimiter whose parse looks most like a table: most
 * multi-cell records, then most consistent column count, then
 * most delimiter hits. Ties go to the file's own hint (.tsv
 * prefers tab, .csv comma), then comma, tab, semicolon. A
 * single-column file keeps its hint.
 */
export function sniffCsvDelimiter(
  text: string,
  hint?: 'csv' | 'tsv',
): CsvDelimiter {
  const sample = text.slice(0, 65_536);
  const order: CsvDelimiter[] =
    hint === 'tsv' ? ['\t', ',', ';'] : [',', '\t', ';'];
  let best: CsvDelimiter = order[0];
  let bestScore: number[] | undefined;
  for (const delimiter of order) {
    const { records } = scanRecords(sample, delimiter, 25, sample.length);
    const widths = records.map((r) => r.cells.length);
    const multi = widths.filter((w) => w > 1).length;
    if (multi === 0) {
      continue;
    }
    const counts = new Map<number, number>();
    for (const w of widths) {
      if (w > 1) {
        counts.set(w, (counts.get(w) ?? 0) + 1);
      }
    }
    const consistent = Math.max(...counts.values());
    const hits = widths.reduce((sum, w) => sum + w - 1, 0);
    const score = [multi, consistent, hits];
    if (
      !bestScore ||
      score[0] > bestScore[0] ||
      (score[0] === bestScore[0] && score[1] > bestScore[1]) ||
      (score[0] === bestScore[0] &&
        score[1] === bestScore[1] &&
        score[2] > bestScore[2])
    ) {
      best = delimiter;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Parse a table, or undefined when there is not even a header.
 * The first record is the header. Reading stops at the caps and
 * says so (truncated) instead of pretending the counts are whole.
 */
export function parseCsvTable(
  text: string,
  hint?: 'csv' | 'tsv',
  caps?: { maxRows?: number; maxChars?: number },
): CsvTable | undefined {
  const delimiter = sniffCsvDelimiter(text, hint);
  const maxRows = caps?.maxRows ?? MAX_CSV_ROWS;
  const maxChars = caps?.maxChars ?? MAX_CSV_CHARS;
  const { records, truncated, unterminatedQuote } = scanRecords(
    text,
    delimiter,
    maxRows + 1,
    maxChars,
  );
  if (records.length === 0) {
    return undefined;
  }
  const [headerRow, ...rows] = records;
  const headers = headerRow.cells;
  const raggedRows: number[] = [];
  rows.forEach((row, index) => {
    if (row.cells.length !== headers.length) {
      raggedRows.push(index + 1);
    }
  });
  return {
    delimiter,
    headers,
    headerRow,
    rows,
    raggedRows,
    truncated,
    unterminatedQuote,
  };
}

/** Spoken form of a header name; empty headers get their number. */
export function spokenHeader(table: CsvTable, index: number): string {
  const name = collapse(table.headers[index] ?? '');
  return name || `column ${index + 1}`;
}

/** One line, whitespace collapsed — embedded newlines speak as spaces. */
function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** A cell as spoken: empty is said, very long cells are capped. */
function spokenCell(value: string | undefined, language: CsvLanguage): string {
  const text = collapse(value ?? '');
  if (!text) {
    return language === 'hi' ? 'खाली' : 'empty';
  }
  if (text.length > 160) {
    return `${text.slice(0, 160)}…`;
  }
  return text;
}

function delimiterName(delimiter: CsvDelimiter, language: CsvLanguage): string {
  if (language === 'hi') {
    return delimiter === '\t'
      ? 'tab से अलग'
      : delimiter === ';'
        ? 'semicolon से अलग'
        : 'comma से अलग';
  }
  return delimiter === '\t'
    ? 'tab-separated'
    : delimiter === ';'
      ? 'semicolon-separated'
      : 'comma-separated';
}

function partialNote(table: CsvTable, language: CsvLanguage): string {
  if (!table.truncated) {
    return '';
  }
  return language === 'hi'
    ? ` यह फ़ाइल बहुत बड़ी है: सिर्फ़ पहली ${table.rows.length} rows पढ़ी गईं, इसलिए गिनती अधूरी है।`
    : ` This file is huge: only the first ${table.rows.length} rows were read, so the counts are partial.`;
}

function headerList(table: CsvTable, language: CsvLanguage): string {
  const names = table.headers.map((_, i) => spokenHeader(table, i));
  const shown = names.slice(0, MAX_CSV_PAIRS_SPOKEN);
  const extra = names.length - shown.length;
  const tail =
    extra > 0
      ? language === 'hi'
        ? `, और ${extra} और`
        : `, and ${extra} more`
      : '';
  return shown.join(', ') + tail;
}

/** "This table has 5 data rows plus a header, 3 columns: …" */
export function formatCsvStats(
  table: CsvTable,
  language: CsvLanguage = 'en',
): string {
  const rows = table.rows.length;
  const columns = table.headers.length;
  const ragged = table.raggedRows.length;
  if (language === 'hi') {
    const raggedNote = ragged
      ? ` ${ragged} rows टेढ़ी हैं (columns की संख्या header से अलग), पहली row ${table.raggedRows[0]}।`
      : '';
    const quoteNote = table.unterminatedQuote
      ? ' एक quoted field बंद नहीं हुआ है।'
      : '';
    return (
      `इस table में header के अलावा ${rows} data rows और ${columns} columns हैं, ` +
      `${delimiterName(table.delimiter, language)}। Columns: ${headerList(table, language)}।` +
      raggedNote +
      quoteNote +
      partialNote(table, language)
    );
  }
  const raggedNote = ragged
    ? ` ${ragged} ${ragged === 1 ? 'row is' : 'rows are'} ragged (a different cell count than the header), first at row ${table.raggedRows[0]}.`
    : '';
  const quoteNote = table.unterminatedQuote
    ? ' One quoted field never closes.'
    : '';
  return (
    `This table has ${rows} data ${rows === 1 ? 'row' : 'rows'} plus a header row, ` +
    `${columns} ${columns === 1 ? 'column' : 'columns'}, ${delimiterName(table.delimiter, language)}. ` +
    `Columns: ${headerList(table, language)}.` +
    raggedNote +
    quoteNote +
    partialNote(table, language)
  );
}

function lineSpan(row: CsvRow, language: CsvLanguage): string {
  if (language === 'hi') {
    return row.startLine === row.endLine
      ? `लाइन ${row.startLine + 1}`
      : `लाइन ${row.startLine + 1} से ${row.endLine + 1}`;
  }
  return row.startLine === row.endLine
    ? `line ${row.startLine + 1}`
    : `lines ${row.startLine + 1} to ${row.endLine + 1}`;
}

/**
 * One row as header: value pairs. `rowNumber` 0 is the header
 * itself; 1..N are data rows. Ragged rows say so and name what
 * is missing or extra; empty cells are spoken as empty.
 */
export function formatCsvRow(
  table: CsvTable,
  rowNumber: number,
  language: CsvLanguage = 'en',
): string {
  if (rowNumber === 0) {
    return language === 'hi'
      ? `Header row, ${lineSpan(table.headerRow, language)}: columns: ${headerList(table, language)}।`
      : `Header row, ${lineSpan(table.headerRow, language)}: columns: ${headerList(table, language)}.`;
  }
  const row = table.rows[rowNumber - 1];
  const pairs: string[] = [];
  const width = Math.max(table.headers.length, row.cells.length);
  const shown = Math.min(width, MAX_CSV_PAIRS_SPOKEN);
  for (let i = 0; i < shown; i++) {
    const label =
      i < table.headers.length
        ? spokenHeader(table, i)
        : language === 'hi'
          ? `अतिरिक्त column ${i + 1}`
          : `extra column ${i + 1}`;
    pairs.push(`${label}: ${spokenCell(row.cells[i], language)}`);
  }
  const more =
    width > shown
      ? language === 'hi'
        ? `; और ${width - shown} columns नहीं पढ़े गए`
        : `; and ${width - shown} more columns not read`
      : '';
  let raggedNote = '';
  if (row.cells.length !== table.headers.length) {
    raggedNote =
      language === 'hi'
        ? ` यह row टेढ़ी है: header के ${table.headers.length} columns के सामने ${row.cells.length} cells।`
        : ` This row is ragged: ${row.cells.length} cells for ${table.headers.length} columns.`;
  }
  if (language === 'hi') {
    return `Row ${rowNumber} / ${table.rows.length}, ${lineSpan(row, language)}: ${pairs.join('; ')}${more}।${raggedNote}`;
  }
  return `Row ${rowNumber} of ${table.rows.length}, ${lineSpan(row, language)}: ${pairs.join('; ')}${more}.${raggedNote}`;
}

/**
 * Which row the cursor is on: 0 for the header, 1..N for data.
 * A cursor in a blank gap or past the end lands on the nearest
 * row at or before it, so stepping never skips a row unseen.
 */
export function csvRowAtLine(table: CsvTable, line: number): number {
  let current = 0;
  if (line >= table.headerRow.startLine) {
    current = 0;
  }
  table.rows.forEach((row, index) => {
    if (line >= row.startLine) {
      current = index + 1;
    }
  });
  return current;
}

/** The row a direction lands on, or undefined past either end. */
export function resolveCsvRow(
  table: CsvTable,
  cursorLine: number,
  direction: CsvDirection,
): number | undefined {
  const current = csvRowAtLine(table, cursorLine);
  if (direction === 'current') {
    return current;
  }
  const target = direction === 'next' ? current + 1 : current - 1;
  return target >= 0 && target <= table.rows.length ? target : undefined;
}

/** Stepping past either end: say so, cursor stays where it is. */
export function formatCsvEdge(
  table: CsvTable,
  direction: 'next' | 'previous',
  language: CsvLanguage = 'en',
): string {
  const total = table.rows.length;
  if (language === 'hi') {
    return direction === 'next'
      ? `यह आखिरी row थी, ${total} में से ${total}। आगे कोई row नहीं है।`
      : 'यह header row है। इससे पहले कोई row नहीं है।';
  }
  return direction === 'next'
    ? `That was the last row, ${total} of ${total}. There is no next row.`
    : 'That was the header row. There is no previous row.';
}

/** Header matching: case, underscores and hyphens do not matter. */
export function normalizeColumnName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type ColumnLookup =
  | { kind: 'found'; index: number }
  | { kind: 'ambiguous'; indexes: number[] }
  | { kind: 'missing' };

/**
 * Resolve a spoken column: a number ("column 2") or a header
 * name ("first name" finds first_name). Duplicated headers are
 * ambiguous, never silently the first.
 */
export function findCsvColumn(table: CsvTable, name: string): ColumnLookup {
  const wanted = normalizeColumnName(name);
  const asNumber = /^column (\d+)$/.exec(wanted) ?? /^(\d+)$/.exec(wanted);
  if (asNumber) {
    const index = parseInt(asNumber[1], 10) - 1;
    return index >= 0 && index < table.headers.length
      ? { kind: 'found', index }
      : { kind: 'missing' };
  }
  const indexes = table.headers
    .map((header, index) => ({ header: normalizeColumnName(header), index }))
    .filter((entry) => entry.header !== '' && entry.header === wanted)
    .map((entry) => entry.index);
  if (indexes.length === 1) {
    return { kind: 'found', index: indexes[0] };
  }
  if (indexes.length > 1) {
    return { kind: 'ambiguous', indexes };
  }
  return { kind: 'missing' };
}

export function formatColumnLookupFailure(
  table: CsvTable,
  name: string,
  lookup: ColumnLookup,
  language: CsvLanguage = 'en',
): string {
  if (lookup.kind === 'ambiguous') {
    const places = lookup.indexes.map((i) => i + 1).join(
      language === 'hi' ? ' और ' : ' and ',
    );
    return language === 'hi'
      ? `"${name}" नाम के ${lookup.indexes.length} columns हैं, column ${places}। नंबर से कहें, जैसे column ${lookup.indexes[0] + 1} पढ़ो।`
      : `There are ${lookup.indexes.length} columns named "${name}", columns ${places}. Say it by number, like read column ${lookup.indexes[0] + 1}.`;
  }
  return language === 'hi'
    ? `इस table में "${name}" नाम का कोई column नहीं है। Columns हैं: ${headerList(table, language)}।`
    : `This table has no column named "${name}". Columns are: ${headerList(table, language)}.`;
}

function parseNumericCell(value: string): number | undefined {
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    return undefined;
  }
  const number = Number(text);
  return Number.isFinite(number) ? number : undefined;
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

/**
 * One column's values, capped, with the total counted. Min, max
 * and average are spoken only when every cell is numeric — an
 * empty or text cell anywhere means no invented statistics.
 */
export function formatCsvColumn(
  table: CsvTable,
  index: number,
  language: CsvLanguage = 'en',
): string {
  const name = spokenHeader(table, index);
  const values = table.rows.map((row) => row.cells[index] ?? '');
  const emptyCount = values.filter((v) => collapse(v) === '').length;
  const shown = values
    .slice(0, MAX_CSV_VALUES_SPOKEN)
    .map((v) => spokenCell(v, language));
  const extra = values.length - shown.length;
  const numbers = values.map(parseNumericCell);
  const allNumeric =
    values.length > 0 && numbers.every((n) => n !== undefined);
  let stats = '';
  if (allNumeric) {
    const nums = numbers as number[];
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const average = nums.reduce((sum, n) => sum + n, 0) / nums.length;
    stats =
      language === 'hi'
        ? ` सबसे छोटा ${formatNumber(min)}, सबसे बड़ा ${formatNumber(max)}, औसत ${formatNumber(average)}।`
        : ` Smallest ${formatNumber(min)}, largest ${formatNumber(max)}, average ${formatNumber(average)}.`;
  }
  if (language === 'hi') {
    const more = extra > 0 ? `, और ${extra} और नहीं पढ़े गए` : '';
    const emptyNote = emptyCount ? ` ${emptyCount} खाली हैं।` : '';
    return (
      `Column ${name}, ${values.length} values: ${shown.join(', ')}${more}।` +
      emptyNote +
      stats +
      partialNote(table, language)
    );
  }
  const more = extra > 0 ? `, and ${extra} more not read` : '';
  const emptyNote = emptyCount
    ? ` ${emptyCount} ${emptyCount === 1 ? 'is' : 'are'} empty.`
    : '';
  return (
    `Column ${name}, ${values.length} ${values.length === 1 ? 'value' : 'values'}: ` +
    `${shown.join(', ')}${more}.` +
    emptyNote +
    stats +
    partialNote(table, language)
  );
}

export interface CsvFindResult {
  /** Data row numbers whose cell exactly matches (case-insensitive). */
  matches: number[];
}

/** Exact-match search in one column; no fuzzy guessing. */
export function findCsvRows(
  table: CsvTable,
  index: number,
  value: string,
): CsvFindResult {
  const wanted = collapse(value).toLowerCase();
  const matches: number[] = [];
  table.rows.forEach((row, i) => {
    if (collapse(row.cells[index] ?? '').toLowerCase() === wanted) {
      matches.push(i + 1);
    }
  });
  return { matches };
}

/** "2 rows where city is Mumbai: rows 1 and 3. Row 1 of 5: …" */
export function formatCsvFind(
  table: CsvTable,
  index: number,
  value: string,
  matches: number[],
  language: CsvLanguage = 'en',
): string {
  const name = spokenHeader(table, index);
  if (matches.length === 0) {
    const searched = table.truncated
      ? language === 'hi'
        ? ` सिर्फ़ पहली ${table.rows.length} rows में खोजा गया।`
        : ` Only the first ${table.rows.length} rows were searched.`
      : '';
    return language === 'hi'
      ? `कोई row नहीं मिली जहाँ ${name} ${value} हो।${searched}`
      : `No row where ${name} is ${value}.${searched}`;
  }
  const named = matches.slice(0, MAX_CSV_MATCHES_SPOKEN);
  const extra = matches.length - named.length;
  const list =
    named.join(', ') +
    (extra > 0
      ? language === 'hi'
        ? `, और ${extra} और`
        : `, and ${extra} more`
      : '');
  const first = formatCsvRow(table, matches[0], language);
  if (language === 'hi') {
    return `${matches.length} rows मिलीं जहाँ ${name} ${value} है: row ${list}। ${first}`;
  }
  return (
    `${matches.length} ${matches.length === 1 ? 'row' : 'rows'} where ${name} is ${value}: ` +
    `${matches.length === 1 ? 'row' : 'rows'} ${list}. ${first}`
  );
}

export type CsvFailure = 'noFile' | 'empty' | 'notCsv';

export function csvFailure(
  reason: CsvFailure,
  language: CsvLanguage = 'en',
  fileName?: string,
): string {
  if (language === 'hi') {
    if (reason === 'noFile') {
      return 'कोई फ़ाइल खुली नहीं है।';
    }
    if (reason === 'empty') {
      return 'यह table खाली है, पढ़ने के लिए कुछ नहीं है।';
    }
    return `${fileName ?? 'यह फ़ाइल'} CSV या TSV फ़ाइल नहीं है। Table पढ़ना .csv और .tsv फ़ाइलों के लिए है।`;
  }
  if (reason === 'noFile') {
    return 'No file is open.';
  }
  if (reason === 'empty') {
    return 'This table is empty — nothing to read.';
  }
  return `${fileName ?? 'This file'} is not a CSV or TSV file. Table reading is for .csv and .tsv files.`;
}

/** "There is no row 9; this table has 5 data rows." */
export function formatCsvRowMissing(
  table: CsvTable,
  rowNumber: number,
  language: CsvLanguage = 'en',
): string {
  if (language === 'hi') {
    return `Row ${rowNumber} नहीं है; इस table में ${table.rows.length} data rows हैं।${partialNote(table, language)}`;
  }
  return `There is no row ${rowNumber}; this table has ${table.rows.length} data ${table.rows.length === 1 ? 'row' : 'rows'}.${partialNote(table, language)}`;
}
