/**
 * Workspace retrieval for offline explanations — pure TypeScript, no
 * VS Code dependency, no network, no AI.
 *
 * The deterministic explainer (understand.ts + errorExplanations.ts)
 * already answers from the code on the machine, but it only looks at
 * the symbol under the cursor. This module grounds those answers in
 * the rest of the workspace:
 *
 * - the comment block directly above a function (its own documentation),
 * - README / docs files that mention the function or error by name,
 * - the local error knowledge base (errorExplanations.ts) as one more
 *   retrievable source, so an error answer can cite it alongside
 *   workspace evidence,
 * - plain text search for a symbol named in an error message, so
 *   "Cannot find name 'user'" can say where 'user' actually appears.
 *
 * Retrieval is deliberately simple and deterministic: token overlap
 * with a small title bonus, so the same workspace always gives the
 * same answer. It is a keyword retriever, not a semantic search — it
 * finds what the workspace literally says, and says nothing when the
 * workspace says nothing. The VS Code wiring that gathers the
 * documents lives in understand.ts; this module only ranks them.
 */

/** One retrievable chunk of workspace text. */
export interface RetrievalDoc {
  /** Stable id, e.g. the file path plus a line, for dedup. */
  id: string;
  /** Where the text came from — spoken in the answer. */
  kind: 'comment' | 'doc' | 'readme' | 'error-kb' | 'code';
  /** Short label, e.g. a file name or an error title. */
  title: string;
  /** The text to match the query against and quote from. */
  text: string;
  /** 1-based line the chunk starts on, when it comes from a file. */
  line?: number;
}

/** One ranked hit: the doc plus why it matched. */
export interface RetrievalHit {
  doc: RetrievalDoc;
  /** 0..1-ish overlap score; only used for ranking, never spoken. */
  score: number;
  /** Query words that actually appear in the doc. */
  matched: string[];
}

/** Words that carry no meaning for retrieval, dropped before matching. */
export const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'of', 'to', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as',
  'and', 'or', 'but', 'not', 'no', 'it', 'its', 'this', 'that', 'these',
  'those', 'what', 'does', 'do', 'did', 'can', 'could', 'should', 'would',
  'how', 'why', 'when', 'where', 'which', 'who', 'whom', 'i', 'you', 'we',
  'explain', 'explains',
  'he', 'she', 'they', 'them', 'his', 'her', 'their', 'my', 'your', 'our',
  'if', 'else', 'then', 'than', 'so', 'such', 'have', 'has', 'had', 'will',
  'just', 'about', 'into', 'over', 'under', 'up', 'down', 'out', 'off',
  'there', 'here', 'all', 'any', 'each', 'more', 'most', 'other', 'some',
  'same', 'too', 'very', 'error', 'errors', 'function', 'file',
]);

/**
 * Split text into lowercase word tokens, dropping stopwords and
 * one-character noise. Identifiers are split on camelCase and
 * underscores too, so a query for "login" matches "loginUser" and
 * "login_user".
 */
export function tokenize(text: string): string[] {
  const seen = new Set<string>();
  const words: string[] = [];
  const push = (token: string): void => {
    if (token.length > 1 && !STOPWORDS.has(token) && !seen.has(token)) {
      seen.add(token);
      words.push(token);
    }
  };
  for (const raw of text.match(/[A-Za-z0-9_$]+/g) ?? []) {
    // Split camelCase and snake_case into parts, keeping the whole
    // identifier as a token as well. Stopwords are dropped in both
    // forms — a query word like "explain" must not match docs.
    // Fast path: a plain lower-case word is its own only part, so the
    // camel/snake splitting below would just rebuild the same string.
    // Most prose and most identifiers take it.
    if (/^[a-z0-9]+$/.test(raw)) {
      push(raw);
      continue;
    }
    push(raw.toLowerCase());
    const parts = raw
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .split(/[^A-Za-z0-9]+/);
    for (const part of parts) {
      if (part) {
        push(part.toLowerCase());
      }
    }
  }
  return words;
}

/**
 * Per-doc token sets, computed once per doc object. Scoring used to
 * re-tokenize every doc's full text on every query — and retrieve()
 * tokenized it a second time to list the matched words. Docs are
 * immutable chunks; the cached text/title are re-checked so a mutated
 * doc can never be scored from stale tokens.
 */
const docTokenCache = new WeakMap<
  RetrievalDoc,
  { text: string; title: string; docTokens: Set<string>; titleTokens: Set<string> }
>();

function tokensFor(doc: RetrievalDoc): {
  docTokens: Set<string>;
  titleTokens: Set<string>;
} {
  let cached = docTokenCache.get(doc);
  if (!cached || cached.text !== doc.text || cached.title !== doc.title) {
    cached = {
      text: doc.text,
      title: doc.title,
      docTokens: new Set(tokenize(doc.text)),
      titleTokens: new Set(tokenize(doc.title)),
    };
    docTokenCache.set(doc, cached);
  }
  return cached;
}

/**
 * Score one doc against the query tokens: the share of query tokens
 * found in the doc, plus a bonus when a query token is in the doc
 * title (a README section or a file named after the thing usually
 * is the thing). Returns 0 when nothing matches.
 */
export function scoreDoc(queryTokens: string[], doc: RetrievalDoc): number {
  return scoreWithTokens([...new Set(queryTokens)], doc).score;
}

/** scoreDoc for an already-deduped query, also returning the matches. */
function scoreWithTokens(
  queryTokens: string[],
  doc: RetrievalDoc,
): { score: number; matched: string[] } {
  if (queryTokens.length === 0) {
    return { score: 0, matched: [] };
  }
  const { docTokens, titleTokens } = tokensFor(doc);
  const matched: string[] = [];
  let titleBonus = 0;
  for (const token of queryTokens) {
    if (docTokens.has(token)) {
      matched.push(token);
      if (titleTokens.has(token)) {
        titleBonus += 1;
      }
    }
  }
  if (matched.length === 0) {
    return { score: 0, matched };
  }
  return {
    score: matched.length / queryTokens.length + titleBonus * 0.25,
    matched,
  };
}

/** Rank docs for a query, best first, dropping anything that scores 0. */
export function retrieve(
  query: string,
  docs: RetrievalDoc[],
  limit = 3,
): RetrievalHit[] {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0 || docs.length === 0 || limit <= 0) {
    return [];
  }
  const hits: RetrievalHit[] = [];
  for (const doc of docs) {
    const { score, matched } = scoreWithTokens(queryTokens, doc);
    if (score <= 0) {
      continue;
    }
    hits.push({ doc, score, matched });
  }
  hits.sort((a, b) => b.score - a.score || a.doc.title.localeCompare(b.doc.title));
  const seen = new Set<string>();
  const out: RetrievalHit[] = [];
  for (const hit of hits) {
    if (seen.has(hit.doc.id)) {
      continue;
    }
    seen.add(hit.doc.id);
    out.push(hit);
    if (out.length >= limit) {
      break;
    }
  }
  return out;
}

/**
 * Pull the comment block directly above a symbol out of the file's
 * lines. `lines` is the whole file (0-based), `symbolStartLine` the
 * 0-based line the symbol starts on. Collects contiguous `//`,
 * `/* ... *\/`, `#` and `"""` comment lines immediately above the
 * symbol, with at most one blank line tolerated between the comment
 * and the symbol. Returns the comment text, or '' when there is none.
 */
export function extractLeadingComment(
  lines: string[],
  symbolStartLine: number,
): string {
  const commentLines: string[] = [];
  let i = symbolStartLine - 1;
  // One blank line between comment and symbol is fine; two means the
  // comment belongs to something else.
  if (i >= 0 && lines[i].trim() === '') {
    i -= 1;
  }
  let inBlock = false;
  // Cap the walk: a stray `*/` in a string must not swallow the file.
  while (i >= 0 && commentLines.length < 30) {
    const raw = lines[i];
    const text = raw.trim();
    if (inBlock) {
      commentLines.unshift(stripCommentLine(text));
      if (text.startsWith('/*') || text.startsWith('/**')) {
        inBlock = false;
      }
      i -= 1;
      continue;
    }
    if (
      text.endsWith('*/') &&
      (text.startsWith('/*') || text.startsWith('*'))
    ) {
      // Only a comment-only line opens the block walk; a code line
      // ending in `*/` (e.g. `const x = 1; /* note */`) is code.
      if (!text.startsWith('/*')) {
        inBlock = true;
      }
      commentLines.unshift(stripCommentLine(text));
      i -= 1;
      continue;
    }
    if (
      text.startsWith('//') ||
      text.startsWith('#') ||
      text.startsWith('*') ||
      text.startsWith('"""') ||
      text.startsWith("'''")
    ) {
      commentLines.unshift(stripCommentLine(text));
      i -= 1;
      continue;
    }
    break;
  }
  return commentLines
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Strip comment markers from one comment line, keeping the words. */
function stripCommentLine(text: string): string {
  return text
    .replace(/^\/\*\*?/, '')
    .replace(/\*\/$/, '')
    .replace(/^\/\/\s?/, '')
    .replace(/^#\s?/, '')
    .replace(/^\*\s?/, '')
    .replace(/^"""/, '')
    .replace(/"""$/, '')
    .replace(/^'''/, '')
    .replace(/'''$/, '')
    .trim();
}

/**
 * Pull the symbol name out of an error message, when the message
 * names one: the quoted name in "Cannot find name 'x'", "'x' is not
 * defined", "Property 'x' does not exist", or the bare name in
 * "ReferenceError: x is not defined". Returns undefined when the
 * message names no symbol.
 */
export function extractErrorSymbol(message: string): string | undefined {
  // "Property 'token' does not exist on type 'User'" names the property
  // first and the type second — match the property, not the type.
  const property = message.match(/Property '([^']+)' does not exist/i);
  if (property) {
    return property[1];
  }
  const quoted = message.match(
    /(?:Cannot find name|is not defined|does not exist on type|reading|is not a function)\s+'([^']+)'/i,
  );
  if (quoted) {
    return quoted[1];
  }
  // "Cannot find module './utils'" names a path, not a symbol.
  const moduleName = message.match(/Cannot find module\s+'([^']+)'/i);
  if (moduleName && /^[A-Za-z_$][\w$]*$/.test(moduleName[1])) {
    return moduleName[1];
  }
  // "'user' is not defined" names the symbol before the verb.
  const quotedFirst = message.match(/^'([^']+)' is not (?:defined|a function)/i);
  if (quotedFirst) {
    return quotedFirst[1];
  }
  const bare = message.match(
    /ReferenceError:\s*([A-Za-z_$][\w$]*) is not defined/i,
  );
  if (bare) {
    return bare[1];
  }
  const reading = message.match(/reading '([^']+)'/i);
  if (reading) {
    return reading[1];
  }
  return undefined;
}

/** One place a symbol literally appears: file plus 1-based line. */
export interface SymbolOccurrence {
  file: string;
  line: number;
  /** The line's text, trimmed, for context. */
  text: string;
}

/**
 * Find whole-word occurrences of `symbol` in a file's lines, skipping
 * the line the error itself points at (that line is already being
 * read). Capped so a huge file stays quick.
 */
export function findSymbolOccurrences(
  symbol: string,
  lines: string[],
  fileName: string,
  skipLine = -1,
  limit = 5,
): SymbolOccurrence[] {
  const out: SymbolOccurrence[] = [];
  if (!symbol.trim() || limit <= 0) {
    return out;
  }
  // \b fails around `$` (a non-word character), so use explicit
  // identifier-character lookarounds instead.
  const pattern = new RegExp(
    `(?<![\\w$])${escapeRegExp(symbol)}(?![\\w$])`,
  );
  for (let i = 0; i < lines.length && out.length < limit; i++) {
    if (i === skipLine) {
      continue;
    }
    if (pattern.test(lines[i])) {
      out.push({ file: fileName, line: i + 1, text: lines[i].trim().slice(0, 120) });
    }
  }
  return out;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** How many retrieval hits are spoken before the list is cut short. */
export const RETRIEVAL_SPOKEN_LIMIT = 3;

/**
 * Render retrieval hits as one speakable fragment, each hit labelled
 * with where it came from. The quoted text is capped so a long README
 * paragraph does not turn into a monologue.
 */
export function formatRetrievalHits(hits: RetrievalHit[]): string {
  if (hits.length === 0) {
    return '';
  }
  const shown = hits.slice(0, RETRIEVAL_SPOKEN_LIMIT);
  const parts = shown.map((hit) => {
    const where =
      hit.doc.kind === 'readme'
        ? `the README${hit.doc.line ? `, line ${hit.doc.line}` : ''}`
        : hit.doc.kind === 'comment'
          ? 'the comment above it'
          : hit.doc.kind === 'doc'
            ? `the docs in ${hit.doc.title}`
            : hit.doc.kind === 'error-kb'
              ? 'the built-in error guide'
              : hit.doc.title;
    const quote = hit.doc.text.replace(/\s+/g, ' ').trim().slice(0, 220);
    return `From ${where}: ${quote}`;
  });
  return parts.join(' ');
}

/** Render symbol occurrences as one speakable fragment. */
export function formatSymbolOccurrences(
  symbol: string,
  occurrences: SymbolOccurrence[],
): string {
  if (occurrences.length === 0) {
    return '';
  }
  const listed = occurrences
    .map((o) => `${o.file}, line ${o.line}`)
    .join('; ');
  return (
    `The name ${symbol} appears in ${occurrences.length} ` +
    `${occurrences.length === 1 ? 'place' : 'places'} in your workspace: ${listed}.`
  );
}
