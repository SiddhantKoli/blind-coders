/**
 * Document reading granularity — pure TypeScript, no VS Code
 * dependency (loop 14, FEATURE AF).
 *
 * Screen-reader paragraph/sentence navigation for prose: a
 * markdown or text file is segmented into blocks (paragraphs,
 * headings, list items, quotes, code fences, tables) and into
 * sentences, so "read this paragraph", "next sentence" and
 * "how many paragraphs in this document" can move the cursor and
 * speak exactly one unit. Spoken text is cleaned of markdown
 * syntax — links speak their text, headings are announced as
 * headings, code fences are announced (language and line count),
 * never dumped.
 *
 * In a code file the same commands still work, honestly: blocks
 * are blank-line chunks and are called blocks, not paragraphs.
 * Sentence splitting knows abbreviations (Dr., e.g.), decimals,
 * dotted acronyms, ellipses and the Hindi danda (।).
 */

export type DocReadLanguage = 'en' | 'hi';
export type DocDirection = 'current' | 'next' | 'previous';
export type DocMode = 'markdown' | 'text' | 'code';
export type DocBlockKind =
  | 'paragraph'
  | 'heading'
  | 'listItem'
  | 'quote'
  | 'codeBlock'
  | 'table'
  | 'rule'
  | 'frontmatter'
  | 'html';

export interface DocBlock {
  kind: DocBlockKind;
  /** Offset of the first non-space character of the block. */
  start: number;
  /** Offset just past the last non-space character. */
  end: number;
  /** 0-based first/last line of the block. */
  startLine: number;
  endLine: number;
  headingLevel?: number;
  /** Ordered-list number, when the item is numbered. */
  listNumber?: number;
  task?: 'open' | 'done';
  codeLanguage?: string;
  tableColumns?: string[];
  tableRows?: number;
  raw: string;
  /** Cleaned text to speak (announcements are built in format*). */
  spoken: string;
}

export interface DocSentence {
  start: number;
  end: number;
  startLine: number;
  endLine: number;
  blockIndex: number;
  kind: DocBlockKind;
  spoken: string;
}

export interface DocSegmentation {
  mode: DocMode;
  blocks: DocBlock[];
  sentences: DocSentence[];
  headingCount: number;
  wordCount: number;
}

/**
 * One spoken unit is capped here. speak() already chunks a long
 * utterance into 600-character pieces for the TTS cap
 * (spoken.ts), so a paragraph under this cap is heard whole,
 * chunked by the speech queue; past it, the answer says the
 * paragraph is long and points at sentence stepping instead of
 * monologuing for minutes.
 */
export const MAX_DOC_SPOKEN_CHARS = 1800;

/** Which reading mode a file gets, from language id or extension. */
export function resolveDocMode(
  fileName: string,
  languageId: string | undefined,
): DocMode {
  const lang = (languageId ?? '').toLowerCase();
  if (lang === 'markdown' || lang === 'mdx') {
    return 'markdown';
  }
  if (lang === 'plaintext' || lang === 'text') {
    return 'text';
  }
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx') {
    return 'markdown';
  }
  if (['txt', 'text', 'rst', 'adoc', 'org', 'tex'].includes(ext)) {
    return 'text';
  }
  // A language id we know is code beats an unknown extension;
  // no language id and no extension is treated as prose text
  // only when the name looks like a document (README, NOTES…).
  if (!lang && !ext && /(readme|notes|license|changelog|todo)/i.test(fileName)) {
    return 'text';
  }
  return 'code';
}

// ---------------------------------------------------------------------------
// Markdown cleaning for speech
// ---------------------------------------------------------------------------

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
};

/**
 * Clean inline markdown so TTS speaks the words, not the syntax:
 * links speak their text, images their alt text, inline code its
 * content, emphasis markers vanish, bare URLs become "link to
 * <host>" instead of a spelled-out address.
 */
export function cleanInlineMarkdown(raw: string): string {
  const held: string[] = [];
  const hold = (value: string): string => {
    held.push(value);
    return `\uE000${held.length - 1}\uE001`;
  };
  let text = raw;
  // Escaped punctuation is literal text, never syntax.
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, (_m, ch: string) =>
    hold(ch),
  );
  // Inline code speaks its content verbatim, uncleaned.
  text = text.replace(/``([^`]+)``|`([^`\n]+)`/g, (_m, dbl, single) =>
    hold(String(dbl ?? single)),
  );
  // Images speak alt text; links speak their text.
  text = text.replace(
    /!\[([^\]]*)\]\([^)]*\)|!\[([^\]]*)\]\[[^\]]*\]/g,
    (_m, altA, altB) => {
      const alt = String(altA ?? altB ?? '').trim();
      return alt ? `image: ${alt}` : 'image';
    },
  );
  text = text.replace(
    /\[([^\]]+)\]\([^)]*\)|\[([^\]]+)\]\[[^\]]*\]/g,
    (_m, textA, textB) => String(textA ?? textB ?? ''),
  );
  // Footnote references are markers, not words.
  text = text.replace(/\[\^[^\]]+\]/g, '');
  // Autolinks and bare URLs: name the host, do not spell the URL.
  text = text.replace(/<(https?:\/\/[^>\s]+)>/g, (_m, url: string) =>
    hold(`link to ${hostOf(url)}`),
  );
  text = text.replace(/https?:\/\/[^\s<>()[\]]+/g, (url) =>
    hold(`link to ${hostOf(url.replace(/[.,;:!?]+$/, ''))}`),
  );
  // HTML tags vanish; entities become the character they mean.
  text = text.replace(/<[^>]+>/g, ' ');
  text = text.replace(/&(#\d+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return HTML_ENTITIES[name.toLowerCase()] ?? whole;
  });
  // Emphasis and friends: keep the words, drop the markers.
  text = text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/(?<![A-Za-z0-9])_([^_\n]+)_(?![A-Za-z0-9])/g, '$1');
  text = text.replace(/\uE000(\d+)\uE001/g, (_m, i: string) =>
    held[parseInt(i, 10)] ?? '',
  );
  return collapseSpoken(text);
}

function hostOf(url: string): string {
  const match = url.match(/^https?:\/\/([^/?#]+)/i);
  return match ? match[1].replace(/^www\./, '') : 'a web page';
}

/** One speakable line: whitespace collapsed, no space before stops. */
export function collapseSpoken(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:।॥%])/g, '$1')
    .trim();
}

// ---------------------------------------------------------------------------
// Sentence splitting
// ---------------------------------------------------------------------------

/** Words whose dot is an abbreviation, never a sentence end. */
const ABBREVIATIONS = new Set([
  'dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st', 'vs', 'etc',
  'approx', 'dept', 'fig', 'figs', 'no', 'vol', 'pp', 'ed', 'eds',
  'al', 'viz', 'cf', 'ca', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul',
  'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'mon', 'tue', 'tues',
  'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun', 'mt', 'ft',
  'inc', 'ltd', 'co', 'corp', 'gen', 'sen', 'rep', 'gov', 'sgt',
  'capt', 'lt', 'col', 'maj', 'rev', 'hon', 'pres', 'ph', 'md',
  'e.g', 'i.e', 'a.m', 'p.m', 'u.s', 'u.k', 'u.s.a', 'ph.d', 'm.d',
  'b.tech', 'm.tech', 'b.sc', 'm.sc',
]);

export interface SentenceRange {
  start: number;
  end: number;
}

/**
 * Mask the parts of a line whose dots are not sentence ends —
 * link destinations, inline code, bare URLs, emails, HTML tags —
 * with same-length spaces, so offsets still map to the raw text.
 */
function maskNonSentenceDots(raw: string): string {
  const blank = (match: string): string => ' '.repeat(match.length);
  // Quantifiers are bounded on purpose: the unbounded email pattern
  // rescanned to end-of-text from every position of a long
  // whitespace-free run (a minified line, a base64 blob), making
  // segmentation quadratic — 20 KB of one word took over a second,
  // 500 KB effectively hung. Bounds are the real maxima (64-char
  // email local part, 63-char DNS labels) or far past any real
  // link destination / HTML tag, so masking is unchanged in prose.
  return raw
    .replace(/``[^`]*``|`[^`\n]*`/g, blank)
    .replace(/\]\([^)]{0,2048}\)/g, blank)
    .replace(/\]\[[^\]]{0,512}\]/g, blank)
    .replace(/\[\^[^\]]{1,512}\]/g, blank)
    .replace(/https?:\/\/\S+/g, blank)
    .replace(/[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g, blank)
    .replace(/<[^>]{1,1024}>/g, blank);
}

const CLOSERS = new Set(['"', "'", '”', '’', ')', ']', '}', '»']);

/**
 * Split raw prose into sentence ranges (offsets relative to
 * `baseOffset`). Handles abbreviations, decimals, initials,
 * dotted acronyms, ellipses, closing quotes and the Hindi
 * danda. A trailing fragment without a stop is still a sentence.
 */
export function splitSentenceRanges(
  raw: string,
  baseOffset = 0,
): SentenceRange[] {
  const masked = maskNonSentenceDots(raw);
  const ranges: SentenceRange[] = [];
  let sentenceStart = skipSentenceLead(raw, 0);
  let i = sentenceStart;
  const push = (end: number): void => {
    const start = skipSentenceLead(raw, sentenceStart);
    let stop = end;
    while (stop > start && /\s/.test(raw[stop - 1])) {
      stop--;
    }
    if (stop > start && /[^\s>*#\-+|]/.test(raw.slice(start, stop))) {
      ranges.push({ start: baseOffset + start, end: baseOffset + stop });
    }
  };
  while (i < masked.length) {
    const ch = masked[i];
    if (!'.!?।॥…'.includes(ch)) {
      i++;
      continue;
    }
    // One terminal cluster: "...", "?!", "।", "…".
    let clusterEnd = i + 1;
    if (ch === '.' || ch === '!' || ch === '?') {
      while (
        clusterEnd < masked.length &&
        '.!?'.includes(masked[clusterEnd])
      ) {
        clusterEnd++;
      }
    }
    const cluster = masked.slice(i, clusterEnd);
    if (cluster === '.' && !isSentenceDot(masked, i)) {
      i = clusterEnd;
      continue;
    }
    // Closing quotes/brackets belong to the sentence they close.
    let end = clusterEnd;
    while (end < masked.length && CLOSERS.has(masked[end])) {
      end++;
    }
    const next = nextMeaningful(masked, end);
    const atEnd = next === undefined;
    const separated =
      atEnd ||
      /\s/.test(masked[end] ?? '') ||
      cluster.includes('।') ||
      cluster.includes('॥');
    if (!separated) {
      i = clusterEnd;
      continue;
    }
    if ((cluster === '.' || cluster.startsWith('...')) && !atEnd) {
      // A dot only ends a sentence before a capital, digit,
      // Devanagari letter or opening quote — "wait. then" and
      // "e.g. this" continue the same sentence.
      const nextChar = masked[next];
      if (!/[A-Z0-9"“‘(\[\u0900-\u097F]/.test(nextChar)) {
        i = clusterEnd;
        continue;
      }
    }
    push(end);
    sentenceStart = end;
    i = end;
  }
  push(masked.length);
  return ranges;
}

/** Is the dot at `i` a sentence stop (not abbreviation/decimal)? */
function isSentenceDot(masked: string, i: number): boolean {
  const before = masked[i - 1] ?? '';
  const after = masked[i + 1] ?? '';
  if (/\d/.test(before) && /\d/.test(after)) {
    return false; // decimal or version: 3.14, 1.2.3
  }
  if (/[A-Za-z0-9]/.test(after)) {
    return false; // file.txt, example.com — no space, no stop
  }
  // Bounded lookback for the word before the dot: slicing from the
  // start of the document for every dot made sentence splitting
  // quadratic in document length. 64 chars covers every
  // abbreviation/initial/acronym; a longer run is a plain word.
  let wordStart = i;
  while (
    wordStart > 0 &&
    i - wordStart < 64 &&
    /[A-Za-z.]/.test(masked[wordStart - 1])
  ) {
    wordStart--;
  }
  const wordMatch = masked
    .slice(wordStart, i)
    .match(/([A-Za-z]+(?:\.[A-Za-z]+)*)$/);
  if (wordMatch) {
    const word = wordMatch[1].toLowerCase();
    if (ABBREVIATIONS.has(word)) {
      return false;
    }
    if (word.length === 1) {
      return false; // an initial: J. R. R. Tolkien
    }
    if (word.includes('.')) {
      return false; // a dotted acronym: U.S. Army
    }
  }
  return true;
}

function nextMeaningful(text: string, from: number): number | undefined {
  let i = from;
  while (i < text.length && /\s/.test(text[i])) {
    i++;
  }
  return i < text.length ? i : undefined;
}

/** Skip whitespace and blockquote markers before a sentence. */
function skipSentenceLead(raw: string, from: number): number {
  let i = from;
  for (;;) {
    while (i < raw.length && /\s/.test(raw[i])) {
      i++;
    }
    if (raw[i] === '>' && (raw[i + 1] === ' ' || raw[i + 1] === '\t')) {
      i += 2;
      continue;
    }
    return i;
  }
}

// ---------------------------------------------------------------------------
// Block segmentation
// ---------------------------------------------------------------------------

interface Line {
  start: number;
  end: number; // past the last character, before the newline
  text: string;
}

function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text[i] === '\n') {
      let end = i;
      if (end > start && text[end - 1] === '\r') {
        end--; // CRLF: the \r is not content
      }
      lines.push({ start, end, text: text.slice(start, end) });
      start = i + 1;
    }
  }
  return lines;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([^`]*)$/;
const ATX_HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const LIST_ITEM = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
const QUOTE_LINE = /^\s{0,3}>\s?(.*)$/;
const LINK_REFERENCE = /^\s{0,3}\[[^\]]+\]:\s*\S+/;
const TABLE_SEPARATOR = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;

function isBlank(line: Line): boolean {
  return line.text.trim() === '';
}

function listItemOf(line: Line): RegExpMatchArray | null {
  if (RULE.test(line.text)) {
    return null;
  }
  return line.text.match(LIST_ITEM);
}

function isTableStart(lines: Line[], i: number): boolean {
  return (
    lines[i].text.includes('|') &&
    i + 1 < lines.length &&
    lines[i + 1].text.includes('-') &&
    TABLE_SEPARATOR.test(lines[i + 1].text)
  );
}

/** Does this line start a new block, interrupting a paragraph? */
function interruptsParagraph(
  lines: Line[],
  i: number,
  mode: DocMode,
): boolean {
  const line = lines[i];
  if (mode === 'markdown') {
    if (
      FENCE.test(line.text) ||
      ATX_HEADING.test(line.text) ||
      RULE.test(line.text) ||
      QUOTE_LINE.test(line.text) ||
      isTableStart(lines, i)
    ) {
      return true;
    }
    const item = listItemOf(line);
    if (item) {
      // CommonMark: an ordered list only interrupts a paragraph
      // when it starts at 1 ("2024. It was…" stays prose).
      const marker = item[2];
      return !/^\d/.test(marker) || parseInt(marker, 10) === 1;
    }
    return false;
  }
  if (mode === 'text') {
    return listItemOf(line) !== null;
  }
  return false;
}

/** Segment a document into blocks and sentences for reading. */
export function segmentDocument(
  text: string,
  mode: DocMode = 'markdown',
): DocSegmentation {
  const lines = splitLines(text);
  const blocks: DocBlock[] = [];
  const makeBlock = (
    kind: DocBlockKind,
    first: number,
    last: number,
    extra: Partial<DocBlock> = {},
  ): DocBlock => {
    const firstLine = lines[first];
    const lastLine = lines[last];
    const start =
      firstLine.start + (firstLine.text.length - firstLine.text.trimStart().length);
    let end = lastLine.end;
    while (end > start && /\s/.test(text[end - 1])) {
      end--;
    }
    const raw = text.slice(start, end);
    const block: DocBlock = {
      kind,
      start,
      end,
      startLine: first,
      endLine: last,
      raw,
      spoken: '',
      ...extra,
    };
    block.spoken = spokenForBlock(block, lines, mode);
    blocks.push(block);
    return block;
  };

  let i = 0;
  // YAML front matter: announced, never read as prose.
  if (
    mode === 'markdown' &&
    lines.length > 1 &&
    lines[0].text.trim() === '---'
  ) {
    for (let j = 1; j < Math.min(lines.length, 200); j++) {
      if (lines[j].text.trim() === '---' || lines[j].text.trim() === '...') {
        makeBlock('frontmatter', 0, j);
        i = j + 1;
        break;
      }
    }
  }

  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      i++;
      continue;
    }
    if (mode === 'markdown') {
      const fence = line.text.match(FENCE);
      if (fence) {
        const marker = fence[1];
        let j = i + 1;
        while (j < lines.length) {
          const close = lines[j].text.match(FENCE);
          if (
            close &&
            close[1][0] === marker[0] &&
            close[1].length >= marker.length
          ) {
            break;
          }
          j++;
        }
        const last = Math.min(j, lines.length - 1);
        makeBlock('codeBlock', i, last, {
          codeLanguage: fence[2].trim().split(/\s+/)[0] || undefined,
        });
        i = last + 1;
        continue;
      }
      const heading = line.text.match(ATX_HEADING);
      if (heading) {
        makeBlock('heading', i, i, { headingLevel: heading[1].length });
        i++;
        continue;
      }
      if (RULE.test(line.text)) {
        makeBlock('rule', i, i);
        i++;
        continue;
      }
      if (LINK_REFERENCE.test(line.text) && !line.text.trimStart().startsWith('[^')) {
        i++; // a link definition is plumbing, not a paragraph
        continue;
      }
      if (/^\s{0,3}<!--/.test(line.text)) {
        let j = i;
        while (j < lines.length && !lines[j].text.includes('-->')) {
          j++;
        }
        i = Math.min(j + 1, lines.length);
        continue;
      }
      if (isTableStart(lines, i)) {
        let j = i + 2;
        while (j < lines.length && !isBlank(lines[j]) && lines[j].text.includes('|')) {
          j++;
        }
        const columns = splitTableRow(line.text).map((cell) =>
          cleanInlineMarkdown(cell),
        );
        makeBlock('table', i, j - 1, {
          tableColumns: columns,
          tableRows: Math.max(0, j - 1 - (i + 2) + 1),
        });
        i = j;
        continue;
      }
      if (/^\s{0,3}<[a-zA-Z!/]/.test(line.text)) {
        let j = i;
        while (j + 1 < lines.length && !isBlank(lines[j + 1])) {
          j++;
        }
        makeBlock('html', i, j);
        i = j + 1;
        continue;
      }
      if (/^( {4}|\t)/.test(line.text)) {
        let j = i;
        while (
          j + 1 < lines.length &&
          (/^( {4}|\t)/.test(lines[j + 1].text) || isBlank(lines[j + 1]))
        ) {
          j++;
        }
        while (j > i && isBlank(lines[j])) {
          j--;
        }
        makeBlock('codeBlock', i, j);
        i = j + 1;
        continue;
      }
    }

    if (mode !== 'code' && QUOTE_LINE.test(line.text) && mode === 'markdown') {
      // Consecutive quote lines are one block; an empty quote
      // line (">") splits it into separate quoted paragraphs.
      let j = i;
      let segmentStart = i;
      const flush = (last: number): void => {
        if (last >= segmentStart) {
          makeBlock('quote', segmentStart, last);
        }
      };
      while (j < lines.length && QUOTE_LINE.test(lines[j].text)) {
        const content = lines[j].text.match(QUOTE_LINE)?.[1] ?? '';
        if (content.trim() === '') {
          flush(j - 1);
          segmentStart = j + 1;
        }
        j++;
      }
      flush(j - 1);
      i = j;
      continue;
    }

    const item = mode !== 'code' ? listItemOf(line) : null;
    if (item) {
      let j = i;
      while (j + 1 < lines.length && !isBlank(lines[j + 1])) {
        const next = lines[j + 1];
        if (listItemOf(next) || interruptsParagraph(lines, j + 1, mode)) {
          break;
        }
        j++; // wrapped / indented continuation of the item
      }
      const marker = item[2];
      const taskMatch = item[3].match(/^\[([ xX])\]\s+/);
      makeBlock('listItem', i, j, {
        listNumber: /^\d/.test(marker) ? parseInt(marker, 10) : undefined,
        task: taskMatch
          ? taskMatch[1].toLowerCase() === 'x'
            ? 'done'
            : 'open'
          : undefined,
      });
      i = j + 1;
      continue;
    }

    // A prose paragraph (or, in code, a blank-line block): lines
    // until a blank line or a line that starts its own block.
    let j = i;
    let setextLevel: number | undefined;
    while (j + 1 < lines.length && !isBlank(lines[j + 1])) {
      const next = lines[j + 1];
      if (mode === 'markdown') {
        const setext = next.text.match(/^\s{0,3}(=+|-+)\s*$/);
        // "Title\n===" is a heading; "Title\n---" too, but only
        // under a one-line paragraph — under more lines, --- is
        // the horizontal rule the author probably meant.
        if (setext && (setext[1].startsWith('=') || j === i)) {
          setextLevel = setext[1].startsWith('=') ? 1 : 2;
          j = j + 1; // the underline belongs to the heading
          break;
        }
      }
      if (interruptsParagraph(lines, j + 1, mode)) {
        break;
      }
      j++;
    }
    if (setextLevel !== undefined) {
      makeBlock('heading', i, j, { headingLevel: setextLevel });
    } else {
      makeBlock('paragraph', i, j);
    }
    i = j + 1;
  }

  const sentences = buildSentences(text, blocks, mode);
  const wordCount = blocks
    .filter((b) =>
      ['paragraph', 'heading', 'listItem', 'quote'].includes(b.kind),
    )
    .reduce(
      (sum, b) => sum + (b.spoken ? b.spoken.split(/\s+/).length : 0),
      0,
    );
  return {
    mode,
    blocks,
    sentences,
    headingCount: blocks.filter((b) => b.kind === 'heading').length,
    wordCount,
  };
}

function splitTableRow(text: string): string[] {
  return text
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** The cleaned spoken text for one block (announcements aside). */
function spokenForBlock(block: DocBlock, lines: Line[], mode: DocMode): string {
  if (mode === 'code') {
    return block.raw.trim();
  }
  const blockLines = lines.slice(block.startLine, block.endLine + 1);
  switch (block.kind) {
    case 'heading': {
      const first = blockLines[0].text;
      const atx = first.match(ATX_HEADING);
      const title = atx
        ? atx[2]
        : blockLines
            .slice(0, -1)
            .map((l) => l.text.trim())
            .join(' ');
      return mode === 'markdown'
        ? cleanInlineMarkdown(title)
        : collapseSpoken(title);
    }
    case 'listItem': {
      const parts = blockLines.map((l, index) => {
        if (index === 0) {
          const item = l.text.match(LIST_ITEM);
          return (item?.[3] ?? l.text).replace(/^\[[ xX]\]\s+/, '');
        }
        return l.text.trim();
      });
      const joined = parts.join(' ');
      return mode === 'markdown'
        ? cleanInlineMarkdown(joined)
        : collapseSpoken(joined);
    }
    case 'quote': {
      const joined = blockLines
        .map((l) => l.text.match(QUOTE_LINE)?.[1] ?? l.text)
        .join(' ');
      return cleanInlineMarkdown(joined);
    }
    case 'paragraph': {
      const joined = blockLines.map((l) => l.text.trim()).join(' ');
      const footnote = joined.match(/^\[\^([^\]]+)\]:\s*(.*)$/);
      if (footnote && mode === 'markdown') {
        return `Footnote ${footnote[1]}: ${cleanInlineMarkdown(footnote[2])}`;
      }
      return mode === 'markdown'
        ? cleanInlineMarkdown(joined)
        : collapseSpoken(joined);
    }
    case 'html':
      return cleanInlineMarkdown(block.raw);
    default:
      return '';
  }
}

function buildSentences(
  text: string,
  blocks: DocBlock[],
  mode: DocMode,
): DocSentence[] {
  const sentences: DocSentence[] = [];
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      lineStarts.push(i + 1);
    }
  }
  const lineOf = (offset: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (lineStarts[mid] <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo;
  };
  blocks.forEach((block, blockIndex) => {
    const wholeUnit =
      block.kind === 'heading' ||
      block.kind === 'codeBlock' ||
      block.kind === 'table' ||
      block.kind === 'rule' ||
      block.kind === 'frontmatter' ||
      (block.kind === 'html' && block.spoken === '');
    if (wholeUnit) {
      sentences.push({
        start: block.start,
        end: block.end,
        startLine: block.startLine,
        endLine: block.endLine,
        blockIndex,
        kind: block.kind,
        spoken: block.spoken,
      });
      return;
    }
    // Sentence offsets are in the raw block; the first sentence
    // starts after any list marker so the cursor lands on words.
    let contentStart = 0;
    if (block.kind === 'listItem') {
      const firstLine = block.raw.split('\n')[0];
      const item = firstLine.match(/^([-*+]|\d{1,3}[.)])\s+(\[[ xX]\]\s+)?/);
      contentStart = item ? item[0].length : 0;
    }
    const ranges = splitSentenceRanges(
      block.raw.slice(contentStart),
      block.start + contentStart,
    );
    if (ranges.length === 0) {
      sentences.push({
        start: block.start,
        end: block.end,
        startLine: block.startLine,
        endLine: block.endLine,
        blockIndex,
        kind: block.kind,
        spoken: block.spoken,
      });
      return;
    }
    for (const range of ranges) {
      const rawSlice = text.slice(range.start, range.end);
      const spoken =
        mode === 'markdown'
          ? cleanInlineMarkdown(
              rawSlice
                .split('\n')
                .map((l) => l.replace(QUOTE_LINE, '$1').trim())
                .join(' '),
            )
          : mode === 'text'
            ? collapseSpoken(rawSlice)
            : rawSlice.trim();
      if (!spoken) {
        continue;
      }
      sentences.push({
        start: range.start,
        end: range.end,
        startLine: lineOf(range.start),
        endLine: lineOf(Math.max(range.start, range.end - 1)),
        blockIndex,
        kind: block.kind,
        spoken,
      });
    }
  });
  return sentences;
}

// ---------------------------------------------------------------------------
// Navigation and spoken formatting
// ---------------------------------------------------------------------------

/**
 * Which unit a direction lands on. Inside a unit, current is
 * that unit and next/previous step one away. In a gap (blank
 * lines), current and next land on the following unit and
 * previous on the one before the gap — so stepping never skips
 * the unit the cursor is sitting in front of.
 */
export function resolveDocIndex(
  units: { start: number; end: number }[],
  cursor: number,
  direction: DocDirection,
): number | undefined {
  if (units.length === 0) {
    return undefined;
  }
  const containing = units.findIndex(
    (u) => cursor >= u.start && cursor <= u.end,
  );
  if (containing >= 0) {
    if (direction === 'current') {
      return containing;
    }
    const target = direction === 'next' ? containing + 1 : containing - 1;
    return target >= 0 && target < units.length ? target : undefined;
  }
  const following = units.findIndex((u) => u.start > cursor);
  if (direction === 'previous') {
    const before = following === -1 ? units.length - 1 : following - 1;
    return before >= 0 ? before : undefined;
  }
  if (following >= 0) {
    return following;
  }
  return direction === 'current' ? units.length - 1 : undefined;
}

/** Cap one spoken body, with a continuation hint when cut. */
export function capDocSpoken(
  body: string,
  unit: 'paragraph' | 'sentence',
  language: DocReadLanguage,
): string {
  if (body.length <= MAX_DOC_SPOKEN_CHARS) {
    return body;
  }
  const window = body.slice(0, MAX_DOC_SPOKEN_CHARS);
  const cut = Math.max(
    window.lastIndexOf('. '),
    window.lastIndexOf('। '),
    window.lastIndexOf(' '),
  );
  const kept = window.slice(0, cut > 0 ? cut + 1 : MAX_DOC_SPOKEN_CHARS).trim();
  if (language === 'hi') {
    return unit === 'paragraph'
      ? `${kept} … यह पैराग्राफ़ लंबा है, कुल ${body.length} अक्षर। इसे टुकड़ों में सुनने के लिए कहें: यह वाक्य पढ़ो, फिर अगला वाक्य।`
      : `${kept} … यह वाक्य लंबा है, कुल ${body.length} अक्षर।`;
  }
  return unit === 'paragraph'
    ? `${kept} … This paragraph is long, ${body.length} characters. Say read this sentence, then next sentence, to hear it in pieces.`
    : `${kept} … This sentence is long, ${body.length} characters.`;
}

function lineSpan(startLine: number, endLine: number, language: DocReadLanguage): string {
  if (language === 'hi') {
    return startLine === endLine
      ? `लाइन ${startLine + 1}`
      : `लाइन ${startLine + 1} से ${endLine + 1}`;
  }
  return startLine === endLine
    ? `line ${startLine + 1}`
    : `lines ${startLine + 1} to ${endLine + 1}`;
}

/** The announcement body for blocks that are not read verbatim. */
function announcementBody(
  block: DocBlock,
  language: DocReadLanguage,
): string | undefined {
  const lineCount = block.endLine - block.startLine + 1;
  switch (block.kind) {
    case 'codeBlock':
      return language === 'hi'
        ? `कोड ब्लॉक${block.codeLanguage ? `, ${block.codeLanguage}` : ''}, ${lineCount} लाइन, पढ़ा नहीं गया।`
        : `Code block${block.codeLanguage ? `, ${block.codeLanguage}` : ''}, ${lineCount} ${lineCount === 1 ? 'line' : 'lines'}, not read aloud.`;
    case 'table': {
      const columns = (block.tableColumns ?? []).filter(Boolean);
      const rows = block.tableRows ?? 0;
      return language === 'hi'
        ? `टेबल, ${rows} पंक्तियाँ${columns.length ? `, कॉलम: ${columns.join(', ')}` : ''}।`
        : `Table, ${rows} ${rows === 1 ? 'row' : 'rows'}${columns.length ? `, columns: ${columns.join(', ')}` : ''}.`;
    }
    case 'rule':
      return language === 'hi' ? 'क्षैतिज रेखा।' : 'Horizontal rule.';
    case 'frontmatter':
      return language === 'hi'
        ? `फ्रंट मैटर, ${lineCount} लाइन, पढ़ा नहीं गया।`
        : `Front matter, ${lineCount} lines, not read aloud.`;
    case 'html':
      return block.spoken
        ? undefined
        : language === 'hi'
          ? `HTML ब्लॉक, ${lineCount} लाइन।`
          : `HTML block, ${lineCount} ${lineCount === 1 ? 'line' : 'lines'}.`;
    default:
      return undefined;
  }
}

function blockBody(block: DocBlock, language: DocReadLanguage): string {
  const announced = announcementBody(block, language);
  if (announced !== undefined) {
    return announced;
  }
  if (block.kind === 'listItem') {
    const label =
      block.task === 'done'
        ? language === 'hi'
          ? 'पूरा किया गया काम: '
          : 'Checked item: '
        : block.task === 'open'
          ? language === 'hi'
            ? 'बाकी काम: '
            : 'Unchecked item: '
          : block.listNumber !== undefined
            ? language === 'hi'
              ? `आइटम ${block.listNumber}: `
              : `Item ${block.listNumber}: `
            : language === 'hi'
              ? 'सूची आइटम: '
              : 'List item: ';
    return label + block.spoken;
  }
  if (block.kind === 'quote') {
    return (language === 'hi' ? 'उद्धरण: ' : 'Quote: ') + block.spoken;
  }
  return block.spoken;
}

/** "Paragraph 2 of 8, lines 5 to 7: …" for one block. */
export function formatParagraphRead(
  seg: DocSegmentation,
  index: number,
  language: DocReadLanguage = 'en',
): string {
  const block = seg.blocks[index];
  const body = capDocSpoken(blockBody(block, language), 'paragraph', language);
  const span = lineSpan(block.startLine, block.endLine, language);
  if (language === 'hi') {
    const heading =
      block.kind === 'heading'
        ? `हेडिंग स्तर ${block.headingLevel ?? 1}। `
        : '';
    return `${heading}पैराग्राफ़ ${index + 1} / ${seg.blocks.length}, ${span}: ${body}`;
  }
  const label = seg.mode === 'code' ? 'Block' : 'Paragraph';
  const heading =
    block.kind === 'heading'
      ? `Heading level ${block.headingLevel ?? 1}. `
      : '';
  return `${heading}${label} ${index + 1} of ${seg.blocks.length}, ${span}: ${body}`;
}

/** "Sentence 3 of 15, line 5: …" for one sentence. */
export function formatSentenceRead(
  seg: DocSegmentation,
  index: number,
  language: DocReadLanguage = 'en',
): string {
  const sentence = seg.sentences[index];
  const block = seg.blocks[sentence.blockIndex];
  const announced = block ? announcementBody(block, language) : undefined;
  const body = capDocSpoken(
    announced ?? sentence.spoken,
    'sentence',
    language,
  );
  const span = lineSpan(sentence.startLine, sentence.endLine, language);
  if (language === 'hi') {
    const heading =
      sentence.kind === 'heading'
        ? `हेडिंग स्तर ${block?.headingLevel ?? 1}। `
        : '';
    return `${heading}वाक्य ${index + 1} / ${seg.sentences.length}, ${span}: ${body}`;
  }
  const heading =
    sentence.kind === 'heading'
      ? `Heading level ${block?.headingLevel ?? 1}. `
      : '';
  return `${heading}Sentence ${index + 1} of ${seg.sentences.length}, ${span}: ${body}`;
}

/** "This document has 8 paragraphs, 2 headings and 15 sentences." */
export function formatDocumentStats(
  seg: DocSegmentation,
  language: DocReadLanguage = 'en',
): string {
  const paragraphs = seg.blocks.length;
  const sentences = seg.sentences.length;
  if (seg.mode === 'code') {
    return language === 'hi'
      ? `यह कोड फ़ाइल है: खाली लाइन से अलग ${paragraphs} ब्लॉक और ${sentences} वाक्य। पैराग्राफ़ और हेडिंग पढ़ना markdown और text के लिए बना है।`
      : `This is a code file: ${paragraphs} blank-line ${paragraphs === 1 ? 'block' : 'blocks'} and ${sentences} ${sentences === 1 ? 'sentence' : 'sentences'}. Paragraph and heading reading is built for markdown and text.`;
  }
  if (language === 'hi') {
    const outline =
      seg.headingCount > 0
        ? ' हेडिंग सुनने के लिए कहें: इस फ़ाइल में क्या है।'
        : '';
    return `इस दस्तावेज़ में ${paragraphs} पैराग्राफ़, ${seg.headingCount} हेडिंग, ${sentences} वाक्य और लगभग ${seg.wordCount} शब्द हैं।${outline}`;
  }
  const outline =
    seg.headingCount > 0
      ? " Say what's in this file to hear the headings."
      : '';
  return (
    `This document has ${paragraphs} ${paragraphs === 1 ? 'paragraph' : 'paragraphs'}, ` +
    `${seg.headingCount} ${seg.headingCount === 1 ? 'heading' : 'headings'}, ` +
    `${sentences} ${sentences === 1 ? 'sentence' : 'sentences'} and about ${seg.wordCount} words.${outline}`
  );
}

export type DocReadFailure = 'noFile' | 'empty';

export function docReadFailure(
  reason: DocReadFailure,
  language: DocReadLanguage = 'en',
): string {
  if (language === 'hi') {
    return reason === 'noFile'
      ? 'कोई फ़ाइल खुली नहीं है।'
      : 'यह फ़ाइल खाली है, पढ़ने के लिए कुछ नहीं है।';
  }
  return reason === 'noFile'
    ? 'No file is open.'
    : 'This file is empty — nothing to read.';
}

/** Stepping past either end: say so, cursor stays where it is. */
export function formatDocEdge(
  unit: 'paragraph' | 'sentence',
  direction: 'next' | 'previous',
  total: number,
  language: DocReadLanguage = 'en',
): string {
  if (language === 'hi') {
    const name = unit === 'paragraph' ? 'पैराग्राफ़' : 'वाक्य';
    return direction === 'next'
      ? `यह आखिरी ${name} था, ${total} में से ${total}। आगे कोई ${name} नहीं है।`
      : `यह पहला ${name} था, ${total} में से 1। इससे पहले कोई ${name} नहीं है।`;
  }
  return direction === 'next'
    ? `That was the last ${unit}, ${total} of ${total}. There is no next ${unit}.`
    : `That was the first ${unit}, 1 of ${total}. There is no previous ${unit}.`;
}

/** Offset to 0-based line/column in a '\n'-joined text. */
export function docOffsetToLineColumn(
  text: string,
  offset: number,
): { line: number; column: number } {
  let line = 0;
  let lineStart = 0;
  const stop = Math.min(offset, text.length);
  for (let i = 0; i < stop; i++) {
    if (text[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: stop - lineStart };
}
