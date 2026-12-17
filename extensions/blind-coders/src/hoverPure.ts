/**
 * Hover / definition / references — pure spoken formatting.
 *
 * The sighted equivalents are mouse-hover (type + docs in a tooltip),
 * F12 go-to-definition, Shift+F12 find-all-references and Alt+F12
 * peek-definition. None of those read aloud, so this feature speaks
 * them: "what type is this" reads the hover, "go to definition"
 * jumps, "find references" lists every use with its line, and "peek
 * definition" reads the definition in place without moving the
 * cursor. The VS Code wiring (hover / definition / reference
 * providers) lives in hoverHandlers.ts; everything here is plain
 * data in, speakable strings out, unit-testable with node.
 *
 * Asked in Hindi, the same answers are spoken back in Hindi (the
 * type signature and code lines themselves stay as written — they
 * are code, not prose).
 */

import { stripMarkdown } from './understandPure';

export type HoverLanguage = 'en' | 'hi';

/** Longest type signature spoken before it is cut short. */
export const HOVER_SIGNATURE_LIMIT = 200;
/** Longest hover documentation spoken before it is cut short. */
export const HOVER_DOCS_LIMIT = 320;
/** Definition lines read by one peek. */
export const PEEK_LINE_LIMIT = 6;
/** Longest single peeked / previewed code line spoken. */
export const CODE_LINE_LIMIT = 100;
/** References spoken in one list before it is cut short. */
export const REFERENCES_SPOKEN_LIMIT = 12;

/** Cut speakable text at a word boundary, marking the cut. */
export function truncateSpeakable(text: string, limit: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) {
    return clean;
  }
  const cut = clean.slice(0, limit);
  const atWord = cut.lastIndexOf(' ');
  return `${(atWord > limit / 2 ? cut.slice(0, atWord) : cut).trimEnd()}…`;
}

// ---------------------------------------------------------------------------
// Hover (type + documentation)
// ---------------------------------------------------------------------------

export interface HoverParts {
  /** The type / signature line, e.g. "function login(user: string): string". */
  signature?: string;
  /** Documentation prose with markdown stripped. */
  docs?: string;
}

const DECLARATION_START =
  /^(?:\([\w ]+\)\s*)?(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function|class|interface|enum|namespace|type|const|let|var|def|fn|func|struct|trait|impl)\b/;

/**
 * Split raw hover contents (markdown strings from the language
 * server) into the type signature and the documentation. TypeScript
 * hovers fence the signature in a code block; other servers send a
 * plain declaration line first. Either way the signature is spoken
 * as the type, and the rest as docs — never as raw markdown.
 */
export function parseHoverContents(contents: string[]): HoverParts {
  let signature: string | undefined;
  const docChunks: string[] = [];
  for (const content of contents) {
    const fenced = content.match(/```[\w-]*\n([\s\S]*?)```/);
    let rest = content;
    if (fenced) {
      if (!signature) {
        signature = fenced[1].replace(/\s+/g, ' ').trim() || undefined;
      }
      rest = content.replace(fenced[0], ' ');
    }
    const plain = stripMarkdown(rest);
    if (!plain) {
      continue;
    }
    if (!signature) {
      // "(function) login(user: string): string Logs a user in." —
      // parenthesised-kind hovers (some servers) carry the signature
      // first, docs after it on the same flattened line.
      const kinded = plain.match(
        /^(\((?:function|method|class|interface|enum|property|variable|const|let|var|type|namespace|module|constructor|field|parameter)\)\s+[\w$.]+(?:\([^)]*\))?(?::\s*[^\s]+(?:\s*\|\s*[^\s]+)*)?)\s*(.*)$/,
      );
      if (kinded) {
        signature = kinded[1].trim();
        if (kinded[2].trim()) {
          docChunks.push(kinded[2].trim());
        }
        continue;
      }
      // No code fence: a leading declaration-shaped line is the type.
      const firstBreak = plain.search(/(?<=[):}])\s+(?=[A-Z])/);
      const head = firstBreak > 0 ? plain.slice(0, firstBreak) : plain;
      if (DECLARATION_START.test(head) && head.length <= HOVER_SIGNATURE_LIMIT) {
        signature = head.trim();
        const tail = firstBreak > 0 ? plain.slice(firstBreak).trim() : '';
        if (tail) {
          docChunks.push(tail);
        }
        continue;
      }
    }
    docChunks.push(plain);
  }
  const docs = docChunks.join(' ').replace(/\s+/g, ' ').trim();
  return {
    signature: signature
      ? truncateSpeakable(signature, HOVER_SIGNATURE_LIMIT)
      : undefined,
    docs: docs ? truncateSpeakable(docs, HOVER_DOCS_LIMIT) : undefined,
  };
}

/** "login. Type: function login(user: string): string. Docs: …" */
export function formatHover(
  word: string,
  parts: HoverParts,
  language: HoverLanguage = 'en',
): string {
  if (!parts.signature && !parts.docs) {
    return language === 'hi'
      ? `${word} के लिए यहाँ कोई hover जानकारी नहीं है। ` +
          'Definition देखने के लिए "definition par jao" कहो।'
      : `No hover information for ${word} here. ` +
          'Say go to definition to see where it is defined.';
  }
  if (language === 'hi') {
    const bits = [`${word}।`];
    if (parts.signature) {
      bits.push(`Type: ${parts.signature}।`);
    }
    if (parts.docs) {
      bits.push(`जानकारी: ${parts.docs}`);
    }
    return bits.join(' ');
  }
  const bits = [`${word}.`];
  if (parts.signature) {
    bits.push(`Type: ${parts.signature}.`);
  }
  if (parts.docs) {
    bits.push(`Docs: ${parts.docs}`);
  }
  return bits.join(' ');
}

// ---------------------------------------------------------------------------
// Definition (jump + peek)
// ---------------------------------------------------------------------------

/** One definition / reference location. Lines are 1-based, as spoken. */
export interface CodePlace {
  file: string;
  line: number;
  /** Trimmed source line at that place, when read. */
  preview?: string;
  /** True for the declaration itself inside a references list. */
  isDefinition?: boolean;
}

/** "Jumped to the definition of login: auth.js, line 1." */
export function formatDefinitionJump(
  word: string,
  place: CodePlace,
  total: number,
  language: HoverLanguage = 'en',
): string {
  const extra =
    total > 1
      ? language === 'hi'
        ? ` कुल ${total} definitions मिलीं, यह पहली है।`
        : ` ${total} definitions found; this is the first.`
      : '';
  return language === 'hi'
    ? `${word} की definition पर पहुँच गए: ${place.file}, line ${place.line}।${extra}`
    : `Jumped to the definition of ${word}: ${place.file}, line ${place.line}.${extra}`;
}

export interface PeekLine {
  line: number;
  text: string;
}

/**
 * Spoken peek: the definition read in place, cursor unmoved, with
 * the way to actually jump there said out loud.
 */
export function formatPeek(
  word: string,
  place: CodePlace,
  lines: PeekLine[],
  language: HoverLanguage = 'en',
): string {
  const shown = lines.slice(0, PEEK_LINE_LIMIT);
  const body = shown
    .map(
      (l) => `Line ${l.line}: ` +
        truncateSpeakable(l.text.trim(), CODE_LINE_LIMIT),
    )
    .join('. ');
  if (language === 'hi') {
    return (
      `${word} की definition की झलक, ${place.file} line ${place.line} से। ` +
      `${body}। तुम वहीं हो जहाँ थे — वहाँ जाने के लिए ` +
      '"definition par jao" कहो।'
    );
  }
  return (
    `Peek at the definition of ${word}, ${place.file} line ${place.line}. ` +
    `${body}. You are still where you were — say go to definition to jump there.`
  );
}

// ---------------------------------------------------------------------------
// References
// ---------------------------------------------------------------------------

/**
 * Dedupe (same file + line reported twice by overlapping providers)
 * and sort: the definition first, then file, then line — the order
 * a listener can build a map from.
 */
export function sortReferences(places: CodePlace[]): CodePlace[] {
  const seen = new Set<string>();
  const unique: CodePlace[] = [];
  for (const place of places) {
    const key = `${place.file}:${place.line}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(place);
  }
  return unique.sort(
    (a, b) =>
      Number(b.isDefinition ?? false) - Number(a.isDefinition ?? false) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );
}

/**
 * "login has 2 references in 1 file, plus its definition in auth.js,
 * line 1: index.ts, line 2: login("siddhant"); …" — the definition
 * is named separately so the reference count is never inflated by it.
 */
export function formatReferences(
  word: string,
  places: CodePlace[],
  language: HoverLanguage = 'en',
): string {
  const sorted = sortReferences(places);
  const definition = sorted.find((p) => p.isDefinition);
  const refs = sorted.filter((p) => !p.isDefinition);
  if (refs.length === 0) {
    if (definition) {
      return language === 'hi'
        ? `${word} का कोई reference नहीं मिला — सिर्फ़ इसकी definition है, ` +
            `${definition.file}, line ${definition.line}।`
        : `${word} has no references — only its definition, ` +
            `${definition.file}, line ${definition.line}.`;
    }
    return language === 'hi'
      ? `${word} का कोई reference नहीं मिला।`
      : `No references found for ${word}.`;
  }
  const files = new Set(refs.map((p) => p.file)).size;
  const shown = refs.slice(0, REFERENCES_SPOKEN_LIMIT);
  const listed = shown
    .map((p) => {
      const preview = p.preview?.trim()
        ? `: ${truncateSpeakable(p.preview.trim(), CODE_LINE_LIMIT)}`
        : '';
      return `${p.file}, line ${p.line}${preview}`;
    })
    .join('; ');
  const extraCount = refs.length - shown.length;
  if (language === 'hi') {
    const defPart = definition
      ? `, और इसकी definition ${definition.file}, line ${definition.line} पर है`
      : '';
    const extra = extraCount > 0 ? ` और ${extraCount} और।` : '';
    return (
      `${word} के ${refs.length} references हैं, ${files} ` +
      `${files === 1 ? 'file' : 'files'} में${defPart}: ${listed}।${extra}`
    );
  }
  const defPart = definition
    ? `, plus its definition in ${definition.file}, line ${definition.line}`
    : '';
  const extra = extraCount > 0 ? ` And ${extraCount} more.` : '';
  return (
    `${word} has ${refs.length} ${refs.length === 1 ? 'reference' : 'references'} ` +
    `in ${files} ${files === 1 ? 'file' : 'files'}${defPart}: ${listed}.${extra}`
  );
}

// ---------------------------------------------------------------------------
// Shared spoken failures
// ---------------------------------------------------------------------------

export type HoverFailure =
  | 'noFile'
  | 'noWord'
  | 'noDefinition'
  | 'noReferences'
  | 'notFound';

export function hoverFailure(
  kind: HoverFailure,
  language: HoverLanguage = 'en',
  word = '',
): string {
  if (language === 'hi') {
    switch (kind) {
      case 'noFile':
        return 'कोई file खुली नहीं है।';
      case 'noWord':
        return 'Cursor किसी नाम पर रखो, फिर पूछो।';
      case 'noDefinition':
        return `${word} की definition नहीं मिली। इस language के लिए कोई language server शायद नहीं है।`;
      case 'noReferences':
        return `${word} का कोई reference नहीं मिला।`;
      case 'notFound':
        return `Workspace में ${word} नाम का कोई symbol नहीं मिला।`;
    }
  }
  switch (kind) {
    case 'noFile':
      return 'No file is open.';
    case 'noWord':
      return 'Put the cursor on a name, then ask again.';
    case 'noDefinition':
      return (
        `No definition found for ${word}. ` +
        'This language may have no language server here.'
      );
    case 'noReferences':
      return `No references found for ${word}.`;
    case 'notFound':
      return `No symbol named ${word} found in the workspace.`;
  }
}
