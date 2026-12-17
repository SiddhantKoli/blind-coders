/**
 * SQL query reader tests — pure tokenizer/parser (statement types,
 * tables, columns, joins, clauses, CTEs/subqueries, destructive
 * verdicts), the never-speak-literals rules (strings, INSERT
 * values, keywords inside strings/comments), cursor extraction
 * (.sql statements, string literals, template interpolations),
 * spoken English/Hindi, and phrase parsing with negations and
 * neighbour non-hijack. Plain node:test; editor wiring is covered
 * end to end in test/simulate-e2e.cjs. Nothing here executes SQL.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  explainSql,
  extractSqlAtCursor,
  findSqlInSelection,
  formatSqlDestructive,
  formatSqlTables,
  looksLikeSql,
  parseSql,
} from '../sqlPure';
import type { SqlInfo } from '../sqlPure';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

function ok(sql: string): SqlInfo {
  const parsed = parseSql(sql);
  assert.ok(parsed.ok, `parses: ${sql}`);
  return parsed.info;
}

test('select: columns, tables, joins, clauses, limit', () => {
  const info = ok(
    'SELECT u.id, u.name, COUNT(*) AS n FROM users u ' +
      'LEFT JOIN orders o ON o.user_id = u.id ' +
      "WHERE u.age >= 18 AND u.city = 'Pune' " +
      'GROUP BY u.id, u.name HAVING COUNT(*) > 2 ' +
      'ORDER BY u.name LIMIT 10',
  );
  assert.equal(info.type, 'select');
  assert.deepEqual(info.tables, ['users', 'orders']);
  assert.deepEqual(info.columns, ['u.id', 'u.name', 'count of all rows as n']);
  assert.equal(info.allColumns, false);
  assert.deepEqual(info.joins, [
    { kind: 'left', table: 'orders', condition: 'o.user_id equals u.id' },
  ]);
  assert.equal(info.where, 'u.age at least 18 and u.city equals a text value');
  assert.equal(info.groupBy, 'u.id, u.name');
  assert.equal(info.having, 'count of all rows greater than 2');
  assert.equal(info.orderBy, 'u.name');
  assert.equal(info.limit, '10');
  assert.equal(info.destructive, false);
  const spoken = explainSql(info);
  assert.match(spoken, /^This is a SELECT query\./);
  assert.match(spoken, /left join on o\.user_id equals u\.id/);
  assert.match(spoken, /limits the result to 10 rows/);
  assert.doesNotMatch(spoken, /Pune/);
});

test('select star, distinct, qualified and comma tables', () => {
  const star = ok('SELECT * FROM public.users');
  assert.equal(star.allColumns, true);
  assert.deepEqual(star.columns, ['all columns']);
  assert.deepEqual(star.tables, ['public.users']);
  assert.match(explainSql(star), /reads all columns from table public\.users/);

  const distinct = ok('SELECT DISTINCT city FROM users, orders');
  assert.equal(distinct.distinct, true);
  assert.deepEqual(distinct.tables, ['users', 'orders']);
  assert.match(explainSql(distinct), /reads distinct city/);

  const qualified = ok('SELECT u.* FROM users u');
  assert.deepEqual(qualified.columns, ['all columns of u']);
});

test('join kinds and USING, capped join conditions', () => {
  const info = ok(
    'SELECT * FROM a INNER JOIN b ON b.id = a.id ' +
      'RIGHT OUTER JOIN c USING (id) CROSS JOIN d ' +
      'FULL JOIN e ON e.id = a.id',
  );
  assert.deepEqual(
    info.joins.map((j) => [j.kind, j.table]),
    [
      ['inner', 'b'],
      ['right', 'c'],
      ['cross', 'd'],
      ['full outer', 'e'],
    ],
  );
  assert.equal(info.joins[1].condition, 'matching id');
  assert.match(explainSql(info), /an inner join/);
});

test('CTEs named, excluded from tables; subqueries counted', () => {
  const info = ok(
    'WITH recent AS (SELECT * FROM orders WHERE total > 100), ' +
      'big AS (SELECT * FROM recent) ' +
      'SELECT * FROM big JOIN users ON users.id = big.user_id ' +
      'WHERE users.id IN (SELECT user_id FROM payments)',
  );
  assert.deepEqual(info.ctes, ['recent', 'big']);
  assert.deepEqual(info.tables, ['orders', 'users', 'payments']);
  assert.equal(info.subqueries, 1);
  assert.match(formatSqlTables(info), /uses 3 tables: orders, users and payments/);
  assert.match(formatSqlTables(info), /recent and big as common table expressions/);
  assert.match(explainSql(info), /2 common table expressions: recent and big/);
  assert.match(explainSql(info), /contains 1 subquery/);

  const fromSub = ok('SELECT * FROM (SELECT id FROM users) AS u');
  assert.deepEqual(fromSub.tables, ['users']);
  assert.equal(fromSub.subqueries, 1);
});

test('keywords inside strings and comments are never counted', () => {
  const info = ok(
    "SELECT note FROM logs WHERE note = 'delete from users; drop table x' " +
      '-- DELETE FROM secrets\n' +
      '/* TRUNCATE TABLE audit */ AND id > 1',
  );
  assert.equal(info.type, 'select');
  assert.deepEqual(info.tables, ['logs']);
  assert.equal(info.destructive, false);
  assert.doesNotMatch(explainSql(info), /secrets|audit|drop/i);

  const hash = ok('SELECT id FROM users # drop table users\nWHERE id = 1');
  assert.equal(hash.destructive, false);
  assert.deepEqual(hash.tables, ['users']);
});

test('quoted identifiers keep their names', () => {
  const info = ok(
    'SELECT "full name", `order` FROM "user data" JOIN [my table] ' +
      'ON [my table].id = "user data".id',
  );
  assert.deepEqual(info.tables, ['user data', 'my table']);
  assert.deepEqual(info.columns, ['full name', 'order']);
});

test('insert: columns and row count, values never spoken', () => {
  const info = ok(
    "INSERT INTO users (name, age) VALUES ('secret-name', 31), ('other', 42), ('third', 7)",
  );
  assert.equal(info.type, 'insert');
  assert.deepEqual(info.tables, ['users']);
  assert.deepEqual(info.columns, ['name', 'age']);
  assert.equal(info.valueRows, 3);
  const spoken = explainSql(info);
  assert.match(spoken, /adds rows to table users, columns name and age/);
  assert.match(spoken, /inserts 3 rows of values; I will not read the values/);
  assert.doesNotMatch(spoken, /secret-name|other|third|31|42/);
  assert.match(formatSqlDestructive(info), /^No, it does not erase data/);

  const fromSelect = ok(
    'INSERT INTO archive (id) SELECT id FROM users WHERE old = 1',
  );
  assert.deepEqual(fromSelect.tables, ['archive', 'users']);
  assert.deepEqual(fromSelect.columns, ['id']);
});

test('update and delete: where decides the warning', () => {
  const bare = ok('UPDATE users SET name = ?, age = 5');
  assert.equal(bare.destructive, true);
  assert.deepEqual(bare.columns, ['name', 'age']);
  assert.match(explainSql(bare), /^Warning: this is a destructive UPDATE/);
  assert.match(formatSqlDestructive(bare), /^Yes\..*no where clause.*every row/);

  const limited = ok('UPDATE users SET name = ? WHERE id = 1');
  assert.equal(limited.destructive, false);
  assert.match(formatSqlDestructive(limited), /Not outright destructive/);
  assert.match(explainSql(limited), /Note: it changes the matching rows/);

  const deleteAll = ok('DELETE FROM users');
  assert.equal(deleteAll.destructive, true);
  assert.match(formatSqlDestructive(deleteAll), /deletes every row in users/);

  const deleteSome = ok('DELETE FROM users WHERE id IN (1, 2)');
  assert.equal(deleteSome.destructive, true);
  assert.match(formatSqlDestructive(deleteSome), /deletes the matching rows/);
});

test('create, drop, truncate, alter', () => {
  const create = ok(
    'CREATE TABLE users (id INT PRIMARY KEY, name TEXT, org_id INT, ' +
      'FOREIGN KEY (org_id) REFERENCES orgs (id))',
  );
  assert.equal(create.objectKind, 'table');
  assert.deepEqual(create.columns, ['id', 'name', 'org_id']);
  assert.match(explainSql(create), /creates a table named users/);
  assert.match(explainSql(create), /references orgs/);
  assert.match(formatSqlDestructive(create), /^No\. This is a CREATE/);

  const drop = ok('DROP TABLE IF EXISTS users, orders');
  assert.equal(drop.destructive, true);
  assert.deepEqual(drop.tables, ['users', 'orders']);
  assert.match(formatSqlDestructive(drop), /^Yes\..*permanently removes/);

  const truncate = ok('TRUNCATE TABLE logs');
  assert.equal(truncate.destructive, true);
  assert.match(formatSqlDestructive(truncate), /removes every row from logs/);

  const alterDrop = ok('ALTER TABLE users DROP COLUMN nickname');
  assert.equal(alterDrop.destructive, true);
  const alterAdd = ok('ALTER TABLE users ADD COLUMN nickname TEXT');
  assert.equal(alterAdd.destructive, false);
  assert.match(formatSqlDestructive(alterAdd), /changes the structure/);
});

test('multiple statements: first explained, destructive tail flagged', () => {
  const info = ok('SELECT id FROM users; DROP TABLE users');
  assert.deepEqual(info.extraStatements, ['drop']);
  assert.equal(info.destructive, true);
  assert.match(explainSql(info), /1 more statement after it; I explained the first/);
  assert.match(formatSqlDestructive(info), /^Yes\..*later statement.*drop/);

  const calm = ok('SELECT 1; SELECT 2');
  assert.equal(calm.destructive, false);
  assert.match(explainSql(calm), /reads 1, with no table/);
});

test('caps: long column lists and conditions are truncated, counted', () => {
  const cols = Array.from({ length: 20 }, (_v, i) => `c${i}`).join(', ');
  const info = ok(`SELECT ${cols} FROM wide`);
  assert.equal(info.columns.length, 12);
  assert.equal(info.columnsTruncated, 8);
  assert.match(explainSql(info), /and 8 more columns/);

  const where = Array.from({ length: 12 }, (_v, i) => `a${i} = ${i}`).join(' AND ');
  const capped = ok(`SELECT id FROM t WHERE ${where}`);
  assert.match(capped.where ?? '', /and more$/);
});

test('union combined, unsupported and empty refused honestly', () => {
  const union = ok('SELECT id FROM a UNION ALL SELECT id FROM b');
  assert.equal(union.combined, 1);
  assert.deepEqual(union.tables, ['a', 'b']);
  assert.match(explainSql(union), /combines 2 queries/);

  assert.equal(parseSql('GRANT SELECT ON users TO app').ok, false);
  assert.equal(parseSql('').ok, false);
  assert.equal(parseSql('-- only a comment').ok, false);
  assert.equal(looksLikeSql('SELECT 1'), true);
  assert.equal(looksLikeSql('const x = 1'), false);
});

test('extraction: .sql statement at cursor, nearest between', () => {
  const doc =
    'SELECT id FROM users;\n\nDELETE FROM logs WHERE id = 1;\nSELECT name FROM orgs;';
  assert.equal(
    extractSqlAtCursor(doc, doc.indexOf('logs'), true),
    'DELETE FROM logs WHERE id = 1',
  );
  // Cursor on the blank line: nearest statement either side.
  const blank = extractSqlAtCursor(doc, doc.indexOf('\n\n') + 1, true);
  assert.ok(blank?.startsWith('SELECT id') || blank?.startsWith('DELETE'));
  // Semicolon inside a string does not split the statement.
  const tricky = "SELECT note FROM logs WHERE note = 'a;b';\nSELECT 2;";
  assert.match(
    extractSqlAtCursor(tricky, 10, true) ?? '',
    /note = 'a;b'/,
  );
});

test('extraction: SQL inside string literals and templates', () => {
  const code =
    'const q = "SELECT id FROM users WHERE id = ?";\nconst label = "hello";';
  assert.equal(
    extractSqlAtCursor(code, code.indexOf('users'), false),
    'SELECT id FROM users WHERE id = ?',
  );
  assert.equal(extractSqlAtCursor(code, code.indexOf('hello'), false), undefined);

  const template =
    'const q = `DELETE FROM users\n  WHERE id = ${userId}`;';
  const found = extractSqlAtCursor(template, template.indexOf('WHERE'), false);
  assert.ok(found);
  const info = ok(found);
  assert.equal(info.type, 'delete');
  assert.match(info.where ?? '', /a parameter/);

  assert.equal(
    findSqlInSelection('  SELECT id FROM users  '),
    'SELECT id FROM users',
  );
  assert.equal(
    findSqlInSelection('const q = "SELECT id FROM users";'),
    'SELECT id FROM users',
  );
  assert.equal(findSqlInSelection('just some prose'), undefined);
});

test('hindi answers are spoken in hindi', () => {
  const info = ok('DELETE FROM users');
  assert.match(explainSql(info, 'hi'), /^चेतावनी: यह एक खतरनाक DELETE query है/);
  assert.match(explainSql(info, 'hi'), /हर row हटा देती है/);
  assert.match(formatSqlDestructive(info, 'hi'), /^हाँ।/);
  assert.match(formatSqlTables(ok('SELECT id FROM users'), 'hi'), /1 table इस्तेमाल/);
  assert.match(
    explainSql(ok('SELECT id, name FROM users LIMIT 5'), 'hi'),
    /users table से id और name पढ़ती है/,
  );
});

test('phrases: english, hindi, negations, neighbours', () => {
  assert.deepEqual(parseVoiceCommand('explain this query'), {
    type: 'explainSql',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what does this sql do'), {
    type: 'explainSql',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('what tables does this query use'), {
    type: 'sqlTables',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is this query destructive'), {
    type: 'sqlDestructive',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('query samjhao'), {
    type: 'explainSql',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('क्वेरी समझाओ'), {
    type: 'explainSql',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('is query mein kaun si tables hain'), {
    type: 'sqlTables',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('kya yeh query destructive hai'), {
    type: 'sqlDestructive',
    language: 'hi',
  });
  // Negations refused, never explained.
  assert.equal(parseVoiceCommand('do not explain this query').type, 'unknown');
  assert.equal(parseVoiceCommand('query mat samjhao').type, 'unknown');
  // Neighbours keep their intents.
  assert.notEqual(parseVoiceCommand('explain this function').type, 'explainSql');
  assert.notEqual(parseVoiceCommand('explain this regex').type, 'explainSql');
  assert.notEqual(parseVoiceCommand('explain this cron').type, 'explainSql');
  assert.notEqual(parseVoiceCommand('describe this table').type, 'explainSql');
  assert.notEqual(parseVoiceCommand('run tests').type, 'explainSql');
  assert.notEqual(
    parseVoiceCommand('explain this query with ai').type,
    'explainSql',
  );
  // Help teaches the phrases under the existing topic.
  assert.match(formatHelp('sql'), /explain this query/);
  assert.match(formatHelp('sql'), /is this query destructive/);
  assert.ok(formatHelp('sql').length < 500);
  assert.ok(formatHelp().length < 500);
});
