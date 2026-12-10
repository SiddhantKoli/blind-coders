/**
 * Pure "understand" helpers — no VS Code dependency, no network, no AI.
 *
 * Outline formatting, code-structure counting, Markdown stripping and
 * usage formatting. Because this module never imports 'vscode', it is
 * unit-testable with plain node (see src/test/understand.test.ts).
 * The VS Code handlers that use these helpers live in understand.ts.
 */

// Pure helpers (no VS Code state)
// ---------------------------------------------------------------------------

/** One symbol in a file outline, with its nested children. */
export interface OutlineEntry {
  name: string;
  kindLabel: string;
  /** 1-based line number. */
  line: number;
  children: OutlineEntry[];
}

/** Flatten a nested outline, keeping nesting depth for spoken indent. */
export function flattenOutline(
  entries: OutlineEntry[],
  depth = 0,
): { name: string; kindLabel: string; line: number; depth: number }[] {
  const out: { name: string; kindLabel: string; line: number; depth: number }[] = [];
  for (const entry of entries) {
    out.push({ name: entry.name, kindLabel: entry.kindLabel, line: entry.line, depth });
    out.push(...flattenOutline(entry.children, depth + 1));
  }
  return out;
}

/** How many outline entries are spoken before the list is cut short. */
export const OUTLINE_SPOKEN_LIMIT = 25;

/** Render a file outline as one speakable paragraph. */
export function formatOutline(entries: OutlineEntry[], fileName: string): string {
  const flat = flattenOutline(entries);
  if (flat.length === 0) {
    return `No symbols found in ${fileName}.`;
  }
  const topLevel = entries.length;
  const shown = flat.slice(0, OUTLINE_SPOKEN_LIMIT);
  const listed = shown
    .map(
      (s) =>
        `${'  '.repeat(s.depth)}${s.kindLabel} ${s.name}, line ${s.line}`,
    )
    .join('; ');
  const extra =
    flat.length > OUTLINE_SPOKEN_LIMIT
      ? ` And ${flat.length - OUTLINE_SPOKEN_LIMIT} more.`
      : '';
  const topNote =
    topLevel === flat.length
      ? `${flat.length} symbols`
      : `${topLevel} top-level symbols, ${flat.length} in total`;
  return (
    `${fileName} has ${topNote}: ${listed}.${extra} ` +
    `Say go to, then a name, to jump to it.`
  );
}

/** Local counts describing a function's shape. */
export interface CodeStructure {
  /** Total lines in the function, including the signature and braces. */
  lines: number;
  loops: number;
  branches: number;
  calls: number;
  returns: number;
}

/**
 * Count a function's structure from its source lines. `lines[0]` is the
 * signature, so calls are counted from line 1 onward — the function name
 * in its own declaration is not a call. Loops are for / while / do;
 * branches are if / else if / else / switch / case / catch / ternary;
 * calls are identifier( occurrences that are not language keywords.
 */
export function summarizeCodeStructure(lines: string[]): CodeStructure {
  let loops = 0;
  let branches = 0;
  let calls = 0;
  let returns = 0;
  const callKeyword = /^(if|for|while|switch|catch|return|function)$/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/\b(for|while|do)\b/.test(line)) {
      loops += 1;
    }
    const branchMatches = line.match(/\b(if|else if|else|switch|case|catch)\b/g);
    if (branchMatches) {
      branches += branchMatches.length;
    }
    // A ternary `? :` is a branch too, but only when it is not a `?.`
    // optional chain and not part of a `??`.
    if (/\?[^?.]/.test(line) && /:/.test(line)) {
      branches += 1;
    }
    if (/\breturn\b/.test(line)) {
      returns += 1;
    }
    if (i === 0) {
      continue;
    }
    for (const match of line.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (!callKeyword.test(match[1])) {
        calls += 1;
      }
    }
  }
  return { lines: lines.length, loops, branches, calls, returns };
}

/** Render a structure summary as a speakable fragment. */
export function formatStructureSummary(structure: CodeStructure): string {
  const plural = (n: number, word: string): string => {
    if (n === 1) {
      return `1 ${word}`;
    }
    // branch -> branches, not branchs.
    const pluralWord = /(ch|sh|s|x|z)$/.test(word) ? `${word}es` : `${word}s`;
    return `${n} ${pluralWord}`;
  };
  return (
    `It has ${plural(structure.lines, 'line')}, ` +
    `${plural(structure.loops, 'loop')}, ` +
    `${plural(structure.branches, 'branch')}, ` +
    `${plural(structure.calls, 'function call')}, and ` +
    `${plural(structure.returns, 'return')}.`
  );
}

/**
 * Strip Markdown formatting for speech: code fences and inline code keep
 * their text, bold/italic markers and headings go, and links keep their
 * visible text.
 */
export function stripMarkdown(text: string): string {
  return text
    .replace(/```[\w-]*\n?/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** One place a symbol is used: file name plus 1-based line. */
export interface UsageLocation {
  file: string;
  line: number;
}

/** How many usage locations are spoken before the list is cut short. */
export const USAGES_SPOKEN_LIMIT = 20;

/** Render usage-search results as one speakable paragraph. */
export function formatUsages(
  name: string,
  locations: UsageLocation[],
): string {
  if (locations.length === 0) {
    return `${name} is not used anywhere else in the workspace.`;
  }
  const shown = locations.slice(0, USAGES_SPOKEN_LIMIT);
  const listed = shown.map((l) => `${l.file}, line ${l.line}`).join('; ');
  const extra =
    locations.length > USAGES_SPOKEN_LIMIT
      ? ` And ${locations.length - USAGES_SPOKEN_LIMIT} more.`
      : '';
  const place = locations.length === 1 ? 'place' : 'places';
  return `${name} is used in ${locations.length} ${place}: ${listed}.${extra}`;
}

// ---------------------------------------------------------------------------
