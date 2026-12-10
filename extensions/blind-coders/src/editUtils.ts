/**
  * Pure helpers for voice editing (edit.ts) — no VS Code dependency, no
  * network, no LLM. Unit-tested in src/test/editUtils.test.ts.
  *
  * Voice transcripts arrive lower-cased (parser.ts normalises them), while
  * code is mixed case, so matching is case-insensitive throughout: "find
  * all login" must match `login`, `Login` and `userLogin` alike.
  */

export interface TextMatch {
  /** 0-based line number. */
  line: number;
  /** 0-based character offset of the match within the line. */
  character: number;
  /** Length of the matched text in characters. */
  length: number;
}

/**
  * Find every occurrence of `text` in `lines`, case-insensitively.
  * Empty search text matches nothing. Overlapping matches on one line
  * are not double-counted: after a match the scan continues past it.
  */
export function findOccurrencesInLines(
  lines: readonly string[],
  text: string,
): TextMatch[] {
  const needle = text.toLowerCase();
  if (!needle) {
    return [];
  }
  const matches: TextMatch[] = [];
  lines.forEach((line, lineIndex) => {
    const haystack = line.toLowerCase();
    let from = 0;
    for (;;) {
      const at = haystack.indexOf(needle, from);
      if (at < 0) {
        break;
      }
      matches.push({ line: lineIndex, character: at, length: needle.length });
      from = at + needle.length;
    }
  });
  return matches;
}

/** Group matches by line, for "line 3 (twice), line 7" style readback. */
export function groupMatchesByLine(
  matches: readonly TextMatch[],
): { line: number; count: number }[] {
  const grouped: { line: number; count: number }[] = [];
  for (const m of matches) {
    const last = grouped[grouped.length - 1];
    if (last && last.line === m.line) {
      last.count += 1;
    } else {
      grouped.push({ line: m.line, count: 1 });
    }
  }
  return grouped;
}

/**
  * Short spoken summary of where matches are, e.g. "lines 3, 7 and 12"
  * (at most `maxLines` entries, then "and N more lines").
  */
export function describeMatchLines(
  matches: readonly TextMatch[],
  maxLines = 5,
): string {
  const grouped = groupMatchesByLine(matches);
  const shown = grouped.slice(0, maxLines);
  const parts = shown.map(
    (g) =>
      `line ${g.line + 1}${g.count > 1 ? ` (${g.count} times)` : ''}`,
  );
  const extra = grouped.length - shown.length;
  if (extra > 0) {
    parts.push(`${extra} more line${extra === 1 ? '' : 's'}`);
  }
  return parts.join(', ');
}
