/**
 * SQL query reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason cronPhrase.ts exists). The
 * parser calls this beside the cron phrases, before the Hindi
 * tables and the AI explain phrases.
 *
 * Exact phrases only, and every one names the query or SQL, so
 * neighbours keep their intents: "explain this function / regex /
 * cron / error", "describe this table" (the CSV table reader),
 * "run tests" and "find query in this file" (voice search) match
 * nothing here. An explicit AI ask ("explain this query with ai")
 * is left for the AI phrases. Negations are refused outright.
 * Asked in Hindi or Hinglish, the answer is spoken back in Hindi
 * (language: 'hi'). Nothing here ever runs the query.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this query',
  'explain the query',
  'explain query',
  'explain this sql',
  'explain this sql query',
  'explain the sql query',
  'what does this query do',
  'what does this sql do',
  'what does this sql query do',
  'what does the query do',
  'describe this query',
  'describe this sql query',
  'read this query',
  'read this sql query',
  'query at cursor',
  'query at the cursor',
  'explain this select statement',
  'what does this select statement do',
]);

const TABLES_EN = new Set([
  'what tables does this query use',
  'which tables does this query use',
  'what tables does this sql use',
  'which tables does this sql query use',
  'what tables are in this query',
  'which tables are in this query',
  'list tables in this query',
  'tables in this query',
  'what tables does the query use',
]);

const DESTRUCTIVE_EN = new Set([
  'is this query destructive',
  'is this sql destructive',
  'is this sql query destructive',
  'is this a destructive query',
  'is this query dangerous',
  'is this sql dangerous',
  'will this query delete data',
  'does this query delete data',
  'will this query destroy data',
]);

const EXPLAIN_HI = new Set([
  'query samjhao',
  'is query ko samjhao',
  'yeh query samjhao',
  'ye query samjhao',
  'yeh query kya karti hai',
  'ye query kya karti hai',
  'is query ka matlab batao',
  'query batao',
  'query padho',
  'sql samjhao',
  'is sql ko samjhao',
  'yeh sql kya karta hai',
  'क्वेरी समझाओ',
  'इस क्वेरी को समझाओ',
  'यह क्वेरी समझाओ',
  'यह क्वेरी क्या करती है',
  'इस क्वेरी का मतलब बताओ',
  'क्वेरी बताओ',
  'क्वेरी पढ़ो',
  'sql समझाओ',
]);

const TABLES_HI = new Set([
  'query mein kaun si tables hain',
  'is query mein kaun si tables hain',
  'is query mein kaun si tables hai',
  'yeh query kaun si tables use karti hai',
  'query ki tables batao',
  'is query ki tables batao',
  'इस क्वेरी में कौन सी टेबल हैं',
  'इस क्वेरी में कौन सी tables हैं',
  'क्वेरी की टेबल बताओ',
  'यह क्वेरी कौन सी टेबल इस्तेमाल करती है',
]);

const DESTRUCTIVE_HI = new Set([
  'kya yeh query destructive hai',
  'kya ye query destructive hai',
  'kya yeh query khatarnak hai',
  'yeh query khatarnak hai kya',
  'kya ye query data delete karegi',
  'kya yeh query data delete karegi',
  'क्या यह क्वेरी खतरनाक है',
  'क्या यह क्वेरी डेटा डिलीट करेगी',
  'क्या यह क्वेरी destructive है',
]);

const KEYWORD = /\bquery\b|\bsql\b|क्वेरी/;

export function parseSqlPhrase(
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
    /\b(?:query|sql) (?:mat|nahi|nahin) (?:samjhao|batao|padho)\b/.test(text) ||
    (/क्वेरी/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainSql', language: 'en' };
  }
  if (TABLES_EN.has(text)) {
    return { type: 'sqlTables', language: 'en' };
  }
  if (DESTRUCTIVE_EN.has(text)) {
    return { type: 'sqlDestructive', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainSql', language: 'hi' };
  }
  if (TABLES_HI.has(text)) {
    return { type: 'sqlTables', language: 'hi' };
  }
  if (DESTRUCTIVE_HI.has(text)) {
    return { type: 'sqlDestructive', language: 'hi' };
  }
  return undefined;
}
