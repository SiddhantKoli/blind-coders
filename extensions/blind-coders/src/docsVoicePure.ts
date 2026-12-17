/**
 * Comments / TODOs / docstrings by voice — pure TypeScript, no VS Code
 * dependency, unit-testable with plain node (see
 * src/test/docsVoice.test.ts). docsVoiceHandlers.ts owns the editor
 * wiring.
 *
 * Comment syntax follows the file's language: `//` for the C family,
 * `#` for Python/Ruby/shell/YAML, `--` for SQL/Lua, `<!-- -->` for
 * HTML/Markdown, `/* *\/` for CSS. An unknown language falls back to
 * `//` (the extension's primary languages) rather than guessing a
 * syntax that could break the file worse.
 *
 * A TODO scan is a plain text scan for the word TODO (also FIXME and
 * XXX, which mean the same thing in practice) — it is not a parse, so
 * a TODO inside a string literal is listed too. That is the honest
 * trade-off every TODO lister makes; the spoken list names file and
 * line so the user can jump there and judge.
 */

import type { CodeLanguage } from './codegen';

/** How a one-line comment is written in a language. */
export interface CommentStyle {
  /** Opening marker, e.g. `//`, `#`, `<!--`. */
  open: string;
  /** Closing marker for block-only languages, e.g. `-->`, else ''. */
  close: string;
}

const HASH_LANGUAGES = new Set([
  'python', 'ruby', 'shellscript', 'bash', 'zsh', 'yaml', 'toml',
  'perl', 'r', 'powershell', 'makefile', 'dockerfile', 'elixir',
  'julia', 'nim', 'crystal',
]);
const DASH_LANGUAGES = new Set(['sql', 'lua', 'haskell', 'elm', 'ada']);
const HTML_LANGUAGES = new Set(['html', 'xml', 'markdown', 'vue', 'svelte']);
const BLOCK_LANGUAGES = new Set(['css', 'scss', 'less']);
const SEMICOLON_LANGUAGES = new Set(['lisp', 'clojure', 'scheme', 'ini']);

const HASH_EXTENSIONS = new Set([
  'py', 'rb', 'sh', 'bash', 'zsh', 'yml', 'yaml', 'toml', 'pl', 'r',
  'ps1', 'ex', 'exs', 'jl', 'nim', 'cr',
]);
const DASH_EXTENSIONS = new Set(['sql', 'lua', 'hs', 'elm']);
const HTML_EXTENSIONS = new Set(['html', 'htm', 'xml', 'md', 'vue', 'svelte']);
const BLOCK_EXTENSIONS = new Set(['css', 'scss', 'less']);
const SEMICOLON_EXTENSIONS = new Set(['lisp', 'clj', 'scm', 'ini']);

/** Comment style for a language id (preferred) or file name. */
export function commentStyleFor(
  fileName: string,
  languageId?: string,
): CommentStyle {
  const id = (languageId ?? '').trim().toLowerCase();
  const ext = (fileName.split('.').pop() ?? '').toLowerCase();
  const pick = (
    ids: Set<string>,
    exts: Set<string>,
    style: CommentStyle,
  ): CommentStyle | undefined =>
    (id && ids.has(id)) || (!id && exts.has(ext)) ? style : undefined;
  return (
    pick(HASH_LANGUAGES, HASH_EXTENSIONS, { open: '#', close: '' }) ??
    pick(DASH_LANGUAGES, DASH_EXTENSIONS, { open: '--', close: '' }) ??
    pick(HTML_LANGUAGES, HTML_EXTENSIONS, { open: '<!--', close: '-->' }) ??
    pick(BLOCK_LANGUAGES, BLOCK_EXTENSIONS, { open: '/*', close: '*/' }) ??
    pick(SEMICOLON_LANGUAGES, SEMICOLON_EXTENSIONS, { open: ';', close: '' }) ??
    { open: '//', close: '' }
  );
}

/**
 * One comment line at the given indent: `  // fix this later`,
 * `# fix this later`, `<!-- fix this later -->`. Whitespace in the
 * spoken text is collapsed; an empty text gives a bare marker the
 * user can dictate into.
 */
export function buildCommentLine(
  text: string,
  style: CommentStyle,
  indent: string,
): string {
  const body = text.replace(/\s+/g, ' ').trim();
  if (!body) {
    return style.close
      ? `${indent}${style.open}  ${style.close}`
      : `${indent}${style.open} `;
  }
  return style.close
    ? `${indent}${style.open} ${body} ${style.close}`
    : `${indent}${style.open} ${body}`;
}

/**
 * The comment body for a TODO: `TODO: fix this later`. A spoken
 * leading "todo" is not doubled ("add a todo todo fix it" and the
 * palette form both land on one TODO), and no text at all still
 * leaves a bare `TODO:` marker to fill in.
 */
export function todoCommentBody(text: string | undefined): string {
  const body = (text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^todo\b[:\s-]*/i, '')
    .trim();
  return body ? `TODO: ${body}` : 'TODO:';
}

/** One TODO/FIXME/XXX found by the scan. Lines are 1-based, as spoken. */
export interface TodoItem {
  /** File the marker was found in (display path), when known. */
  file?: string;
  line: number;
  /** Marker word as written, upper-cased: TODO, FIXME or XXX. */
  marker: string;
  /** Text after the marker, trimmed (may be empty). */
  text: string;
}

const TODO_PATTERN = /\b(TODO|FIXME|XXX)\b[:\s-]*(.*)$/i;

/** Every TODO/FIXME/XXX marker in these lines, in file order. */
export function scanTodos(lines: string[], file?: string): TodoItem[] {
  const items: TodoItem[] = [];
  lines.forEach((lineText, index) => {
    const match = TODO_PATTERN.exec(lineText);
    if (!match) {
      return;
    }
    // Strip a trailing block-comment closer so "/* TODO: x */" reads
    // as "x", not "x */".
    const text = match[2].replace(/\s*(?:\*\/|-->)\s*$/, '').trim();
    items.push({
      ...(file ? { file } : {}),
      line: index + 1,
      marker: match[1].toUpperCase(),
      text,
    });
  });
  return items;
}

/** How many TODOs are spoken in one list before the rest are counted. */
export const TODO_LIST_LIMIT = 10;

/**
 * "List todos" spoken form: the count first, then each marker with
 * its file (workspace scope) and line, capped so one utterance stays
 * short; the remainder is counted, never silently dropped. `scope`
 * is what was searched, spoken so "no TODOs" is never ambiguous.
 */
export function formatTodoList(
  items: TodoItem[],
  scope: string,
  limit: number = TODO_LIST_LIMIT,
): string {
  if (items.length === 0) {
    return `No TODOs ${scope}.`;
  }
  const shown = items.slice(0, limit);
  const parts = shown.map((item, i) => {
    const where = item.file
      ? `${item.file}, line ${item.line}`
      : `line ${item.line}`;
    const what = item.text ? `${item.marker}: ${item.text}` : item.marker;
    return `${i + 1}. ${where}: ${what}`;
  });
  const extra = items.length - shown.length;
  const tail = extra > 0 ? ` And ${extra} more not read out.` : '';
  const noun = items.length === 1 ? 'TODO' : 'TODOs';
  return `${items.length} ${noun} ${scope}. ${parts.join('. ')}.${tail}`;
}

/**
 * A docstring skeleton for a function: JSDoc above the function for
 * JavaScript/TypeScript, a triple-quoted docstring as the first body
 * line for Python. Parameter names come from the real signature;
 * the summary and return lines are placeholders the user dictates
 * over — a skeleton, never invented documentation. `indent` is the
 * function line's indent; `unit` is one indent level (Python body).
 */
export function buildDocstringSkeleton(
  name: string,
  params: string[],
  language: CodeLanguage,
  indent: string,
  unit: string,
): string[] {
  if (language === 'python') {
    const body = indent + unit;
    const lines = [
      `${body}"""TODO: describe ${name}.`,
      '',
      ...(params.length ? [`${body}Args:`] : []),
      ...params.map((param) => `${body}${unit}${param}: TODO.`),
      ...(params.length ? [''] : []),
      `${body}Returns:`,
      `${body}${unit}TODO.`,
      `${body}"""`,
    ];
    return lines;
  }
  return [
    `${indent}/**`,
    `${indent} * TODO: describe ${name}.`,
    ...params.map((param) => `${indent} * @param ${param} TODO.`),
    `${indent} * @returns TODO.`,
    `${indent} */`,
  ];
}

/**
 * Does a docstring already sit where the skeleton would go? For
 * JavaScript/TypeScript that is a JSDoc block ending on the line
 * directly above the function; for Python a triple-quoted string as
 * the first body line after the `def`. Adding a second skeleton on
 * top of real documentation would be worse than refusing, so the
 * handler checks this first and says so.
 */
export function hasDocstring(
  lines: string[],
  functionLine: number,
  language: CodeLanguage,
): boolean {
  if (language === 'python') {
    for (let i = functionLine + 1; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) {
        continue;
      }
      return trimmed.startsWith('"""') || trimmed.startsWith("'''");
    }
    return false;
  }
  for (let i = functionLine - 1; i >= 0; i--) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      continue;
    }
    return trimmed.endsWith('*/') || trimmed.startsWith('/**');
  }
  return false;
}
