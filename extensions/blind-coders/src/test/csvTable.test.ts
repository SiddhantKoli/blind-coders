/**
 * CSV/TSV table tests — pure parser, spoken formatting and
 * phrase parsing. Plain node:test; the VS Code wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  csvFailure,
  csvRowAtLine,
  detectCsvKind,
  findCsvColumn,
  findCsvRows,
  formatColumnLookupFailure,
  formatCsvColumn,
  formatCsvEdge,
  formatCsvFind,
  formatCsvRow,
  formatCsvRowMissing,
  formatCsvStats,
  parseCsvTable,
  resolveCsvRow,
  sniffCsvDelimiter,
} from '../csvTablePure';
import { parseVoiceCommand } from '../parser';

const PEOPLE = [
  'name,age,city',
  'Asha,30,Mumbai',
  '"Rao, Dev",25,"Pune',
  'West"',
  'Meera,,Mumbai',
  'Kiran,40',
].join('\n');

test('parseCsvTable: quoted commas, embedded newline, empty cells', () => {
  const table = parseCsvTable(PEOPLE, 'csv')!;
  assert.equal(table.delimiter, ',');
  assert.deepEqual(table.headers, ['name', 'age', 'city']);
  assert.equal(table.rows.length, 4);
  assert.deepEqual(table.rows[1].cells, ['Rao, Dev', '25', 'Pune\nWest']);
  assert.equal(table.rows[1].startLine, 2);
  assert.equal(table.rows[1].endLine, 3);
  assert.deepEqual(table.rows[2].cells, ['Meera', '', 'Mumbai']);
  // Kiran's row is short one cell: ragged, announced not padded away.
  assert.deepEqual(table.raggedRows, [4]);
  assert.equal(table.truncated, false);
});

test('parseCsvTable: escaped quotes, CRLF, BOM, blank lines, spaces', () => {
  const table = parseCsvTable(
    '﻿name, quote\r\n\r\nAsha, "she said ""hi"""\r\nDev, plain \r\n',
    'csv',
  )!;
  assert.deepEqual(table.headers, ['name', 'quote']);
  assert.equal(table.rows.length, 2);
  assert.deepEqual(table.rows[0].cells, ['Asha', 'she said "hi"']);
  assert.deepEqual(table.rows[1].cells, ['Dev', 'plain']);
  assert.equal(table.rows[0].startLine, 2);
});

test('sniffCsvDelimiter: tab, semicolon with decimal commas, hint kept', () => {
  assert.equal(sniffCsvDelimiter('a\tb\n1\t2', 'tsv'), '\t');
  assert.equal(
    sniffCsvDelimiter('name;score\nAsha;3,5\nDev;4,0', 'csv'),
    ';',
  );
  assert.equal(sniffCsvDelimiter('a,b\n"x,y",2', 'csv'), ',');
  // Single column: nothing to sniff, the file hint stands.
  assert.equal(sniffCsvDelimiter('only\none\ncolumn', 'tsv'), '\t');
  const semi = parseCsvTable('name;age\nAsha;30', 'csv')!;
  assert.deepEqual(semi.rows[0].cells, ['Asha', '30']);
});

test('parseCsvTable: empty, header-only, unterminated quote, cap', () => {
  assert.equal(parseCsvTable('', 'csv'), undefined);
  assert.equal(parseCsvTable('\n\n', 'csv'), undefined);
  const headerOnly = parseCsvTable('a,b,c', 'csv')!;
  assert.equal(headerOnly.rows.length, 0);
  assert.match(formatCsvStats(headerOnly), /0 data rows plus a header row, 3 columns/);
  const open = parseCsvTable('a,b\n"x,y', 'csv')!;
  assert.equal(open.unterminatedQuote, true);
  assert.match(formatCsvStats(open), /quoted field never closes/);
  const many = ['n', ...Array.from({ length: 50 }, (_, i) => String(i))].join('\n');
  const capped = parseCsvTable(many, 'csv', { maxRows: 10 })!;
  assert.equal(capped.rows.length, 10);
  assert.equal(capped.truncated, true);
  assert.match(formatCsvStats(capped), /huge: only the first 10 rows were read, so the counts are partial/);
  assert.match(formatCsvRowMissing(capped, 40), /no row 40; this table has 10 data rows\..*partial/);
});

test('detectCsvKind: extension and language id, code refused', () => {
  assert.equal(detectCsvKind('/w/people.csv', 'plaintext'), 'csv');
  assert.equal(detectCsvKind('/w/people.TSV', undefined), 'tsv');
  assert.equal(detectCsvKind('/w/data', 'csv'), 'csv');
  assert.equal(detectCsvKind('/w/auth.js', 'javascript'), undefined);
  assert.match(csvFailure('notCsv', 'en', 'auth.js'), /^auth\.js is not a CSV or TSV file\./);
  assert.match(csvFailure('notCsv', 'hi', 'auth.js'), /auth\.js CSV या TSV फ़ाइल नहीं है/);
});

test('formatCsvStats and formatCsvRow: pairs, empty, ragged, header', () => {
  const table = parseCsvTable(PEOPLE, 'csv')!;
  assert.equal(
    formatCsvStats(table),
    'This table has 4 data rows plus a header row, 3 columns, comma-separated. ' +
      'Columns: name, age, city. 1 row is ragged (a different cell count than the header), first at row 4.',
  );
  assert.equal(
    formatCsvRow(table, 1),
    'Row 1 of 4, line 2: name: Asha; age: 30; city: Mumbai.',
  );
  assert.equal(
    formatCsvRow(table, 2),
    'Row 2 of 4, lines 3 to 4: name: Rao, Dev; age: 25; city: Pune West.',
  );
  assert.match(formatCsvRow(table, 3), /age: empty; city: Mumbai/);
  assert.equal(
    formatCsvRow(table, 4),
    'Row 4 of 4, line 6: name: Kiran; age: 40; city: empty. ' +
      'This row is ragged: 2 cells for 3 columns.',
  );
  assert.equal(
    formatCsvRow(table, 0),
    'Header row, line 1: columns: name, age, city.',
  );
  assert.match(formatCsvRow(table, 1, 'hi'), /^Row 1 \/ 4, लाइन 2: name: Asha/);
  assert.match(formatCsvStats(table, 'hi'), /4 data rows और 3 columns/);
});

test('row stepping: cursor line, edges, blank gaps', () => {
  const table = parseCsvTable(PEOPLE, 'csv')!;
  assert.equal(csvRowAtLine(table, 0), 0);
  assert.equal(csvRowAtLine(table, 3), 2); // inside the quoted newline
  assert.equal(resolveCsvRow(table, 0, 'next'), 1);
  assert.equal(resolveCsvRow(table, 1, 'previous'), 0);
  assert.equal(resolveCsvRow(table, 0, 'previous'), undefined);
  assert.equal(resolveCsvRow(table, 5, 'next'), undefined);
  assert.match(formatCsvEdge(table, 'next'), /last row, 4 of 4/);
  assert.match(formatCsvEdge(table, 'previous'), /header row/);
  assert.match(formatCsvEdge(table, 'next', 'hi'), /आखिरी row/);
});

test('columns: lookup by name/number, duplicates, missing', () => {
  const table = parseCsvTable('first_name,age,age\nAsha,30,31', 'csv')!;
  assert.deepEqual(findCsvColumn(table, 'first name'), { kind: 'found', index: 0 });
  assert.deepEqual(findCsvColumn(table, 'column 3'), { kind: 'found', index: 2 });
  assert.deepEqual(findCsvColumn(table, 'AGE'), { kind: 'ambiguous', indexes: [1, 2] });
  assert.deepEqual(findCsvColumn(table, 'salary'), { kind: 'missing' });
  assert.match(
    formatColumnLookupFailure(table, 'age', findCsvColumn(table, 'age')),
    /2 columns named "age", columns 2 and 3\. Say it by number/,
  );
  assert.match(
    formatColumnLookupFailure(table, 'salary', findCsvColumn(table, 'salary')),
    /no column named "salary"\. Columns are: first_name, age, age\./,
  );
});

test('formatCsvColumn: capped values, empty count, numeric stats gated', () => {
  const numeric = parseCsvTable('name,age\nAsha,30\nDev,25\nMeera,35', 'csv')!;
  assert.equal(
    formatCsvColumn(numeric, 1),
    'Column age, 3 values: 30, 25, 35. Smallest 25, largest 35, average 30.',
  );
  // One empty cell: no statistics are invented.
  const withEmpty = parseCsvTable(PEOPLE, 'csv')!;
  const spoken = formatCsvColumn(withEmpty, 1);
  assert.match(spoken, /Column age, 4 values: 30, 25, empty, 40\. 1 is empty\./);
  assert.doesNotMatch(spoken, /average/);
  // Text column: values only.
  assert.doesNotMatch(formatCsvColumn(withEmpty, 2), /Smallest/);
  // Cap: 25 values speak 20 and count the rest.
  const many = parseCsvTable(
    ['n', ...Array.from({ length: 25 }, (_, i) => String(i + 1))].join('\n'),
    'csv',
  )!;
  assert.match(formatCsvColumn(many, 0), /25 values: 1, 2,.*20, and 5 more not read\. Smallest 1, largest 25, average 13\./);
  assert.match(formatCsvColumn(numeric, 1, 'hi'), /सबसे छोटा 25, सबसे बड़ा 35, औसत 30/);
});

test('findCsvRows: exact match, capped list, no match, partial', () => {
  const table = parseCsvTable(PEOPLE, 'csv')!;
  assert.deepEqual(findCsvRows(table, 2, 'mumbai').matches, [1, 3]);
  assert.deepEqual(findCsvRows(table, 2, 'Mum').matches, []); // exact only
  assert.match(
    formatCsvFind(table, 2, 'mumbai', [1, 3]),
    /^2 rows where city is mumbai: rows 1, 3\. Row 1 of 4, line 2:/,
  );
  assert.match(
    formatCsvFind(table, 2, 'delhi', []),
    /^No row where city is delhi\.$/,
  );
  assert.match(formatCsvFind(table, 2, 'mumbai', [1], 'hi'), /rows मिलीं जहाँ city mumbai है/);
});

test('phrases: english table asks', () => {
  assert.deepEqual(parseVoiceCommand('how many rows and columns'), {
    type: 'csvStats', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('read this row'), {
    type: 'readCsvRow', direction: 'current', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('next row'), {
    type: 'readCsvRow', direction: 'next', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('previous row'), {
    type: 'readCsvRow', direction: 'previous', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to row 5'), {
    type: 'goToCsvRow', row: 5, language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('go to row five'), {
    type: 'goToCsvRow', row: 5, language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('read the header row'), {
    type: 'goToCsvRow', row: 0, language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('read column age'), {
    type: 'readCsvColumn', name: 'age', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what is in column name'), {
    type: 'readCsvColumn', name: 'name', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('find row where city is Mumbai'), {
    type: 'findCsvRow', column: 'city', value: 'mumbai', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('find row where first name is Asha Rao'), {
    type: 'findCsvRow', column: 'first name', value: 'asha rao', language: 'en',
  });
});

test('phrases: hindi and hinglish asks answer in hindi', () => {
  for (const [phrase, type] of [
    ['kitni rows hain', 'csvStats'],
    ['कितनी rows हैं', 'csvStats'],
    ['ye row padho', 'readCsvRow'],
    ['agli row padho', 'readCsvRow'],
    ['अगली row पढ़ो', 'readCsvRow'],
    ['पिछली row', 'readCsvRow'],
    ['row 5 par jao', 'goToCsvRow'],
    ['row पाँच पर जाओ', 'goToCsvRow'],
    ['age column padho', 'readCsvColumn'],
    ['age कॉलम पढ़ो', 'readCsvColumn'],
    ['city mumbai wali row dhundho', 'findCsvRow'],
  ] as const) {
    const intent = parseVoiceCommand(phrase);
    assert.equal(intent.type, type, phrase);
    assert.equal(
      (intent as { language?: string }).language,
      'hi',
      phrase,
    );
  }
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not read the next row',
    "don't go to row 5",
    'never read column age',
    'row mat padho',
    'agli row mat padho',
    'अगली row मत पढ़ो',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('read this line').type, 'readLine');
  assert.equal(parseVoiceCommand('read this paragraph').type, 'readParagraph');
  assert.equal(parseVoiceCommand('next error').type, 'nextError');
  assert.equal(parseVoiceCommand('next function').type, 'nextFunction');
  assert.equal(parseVoiceCommand('next paragraph').type, 'readParagraph');
  assert.deepEqual(parseVoiceCommand('go to line 5'), { type: 'goToLine', line: 5 });
  assert.equal(parseVoiceCommand('find login in this file').type, 'findAll');
  assert.equal(parseVoiceCommand('what is in this file').type, 'fileOutline');
  assert.equal(parseVoiceCommand('what keys are here').type, 'listDataKeys');
  assert.equal(parseVoiceCommand('how many lines of code').type, 'workspaceSummary');
});
