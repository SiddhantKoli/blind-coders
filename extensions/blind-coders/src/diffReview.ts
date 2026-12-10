/**
  * Diff review by voice — pure TypeScript, no VS Code dependency.
  *
  * Parses unified `git diff` output into hunks that can be read aloud one
  * at a time (file, lines added/removed, the changed lines) and turned
  * back into a single-hunk patch, so one hunk can be reverted with
  * `git apply --reverse` without touching the rest of the diff.
  *
  * The patch is rebuilt from the hunk's verbatim lines (including the
  * `diff --git` / `---` / `+++` / `@@` headers and any
  * `\ No newline at end of file` lines), so the reverse apply sees the
  * same context git produced.
  */

export type DiffLineType = 'add' | 'del' | 'ctx';

export interface DiffLine {
  type: DiffLineType;
  /** Line text without its leading + / - / space marker. */
  text: string;
  /** The original line, marker included (used to rebuild the patch). */
  raw: string;
}

export interface DiffHunk {
  /** Path as shown in the `+++ b/<path>` header. */
  file: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  /** The `@@ -a,b +c,d @@` header, verbatim (may carry function context). */
  header: string;
  lines: DiffLine[];
}

/** `diff --git a/<path> b/<path>` — starts a file's diff. */
const DIFF_GIT = /^diff --git a\/(.+?) b\/(.+?)\s*$/;
/** `+++ b/<path>` — the file the hunk belongs to. */
const NEW_FILE = /^\+\+\+ b\/(.+?)\s*$/;
/** `@@ -10,3 +10,4 @@ optional context` — starts a hunk. */
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

/** Parse unified diff text into hunks, in order. */
export function parseDiff(text: string): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  let file = '';
  let current: DiffHunk | undefined;
  /** Adds / deletes / context lines consumed by the current hunk. */
  let added = 0;
  let deleted = 0;
  let context = 0;

  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    const diffGit = line.match(DIFF_GIT);
    if (diffGit) {
      file = diffGit[2];
      current = undefined;
      continue;
    }
    const newFile = line.match(NEW_FILE);
    if (newFile) {
      file = newFile[1];
      continue;
    }
    const header = line.match(HUNK_HEADER);
    if (header) {
      current = {
        file,
        oldStart: parseInt(header[1], 10),
        oldCount: header[2] ? parseInt(header[2], 10) : 1,
        newStart: parseInt(header[3], 10),
        newCount: header[4] ? parseInt(header[4], 10) : 1,
        header: line,
        lines: [],
      };
      added = 0;
      deleted = 0;
      context = 0;
      hunks.push(current);
      continue;
    }
    if (!current) {
      continue;
    }
    // A hunk is complete once its added + context lines reach newCount
    // and its deleted + context lines reach oldCount (context lines
    // count in both). After that, blank lines between files and the
    // trailing newline are not part of this hunk — swallowing them
    // would corrupt a reverse apply.
    const complete =
      added + context >= current.newCount &&
      deleted + context >= current.oldCount;
    if (complete) {
      continue;
    }
    if (line.startsWith('+')) {
      current.lines.push({ type: 'add', text: line.slice(1), raw: line });
      added += 1;
    } else if (line.startsWith('-')) {
      current.lines.push({ type: 'del', text: line.slice(1), raw: line });
      deleted += 1;
    } else if (line.startsWith(' ')) {
      current.lines.push({ type: 'ctx', text: line.slice(1), raw: line });
      context += 1;
    } else if (line.startsWith('\\')) {
      // `\ No newline at end of file` — context for the patch, kept
      // verbatim so a reverse apply still matches. It is not a body
      // line, so it does not count towards the hunk length.
      current.lines.push({ type: 'ctx', text: line, raw: line });
    } else if (line === '') {
      // Some tools emit a truly empty line for an empty context line.
      current.lines.push({ type: 'ctx', text: '', raw: ' ' });
      context += 1;
    }
    // Anything else (e.g. `index …`, `--- a/…`) is not hunk content.
  }
  return hunks;
}

function addedLines(hunk: DiffHunk): string[] {
  return hunk.lines.filter((l) => l.type === 'add').map((l) => l.text);
}

function removedLines(hunk: DiffHunk): string[] {
  return hunk.lines.filter((l) => l.type === 'del').map((l) => l.text);
}

const MAX_SPOKEN_LINES = 5;

/**
  * Spoken form of one hunk: position, file, line range, counts, and the
  * changed lines themselves (capped, so a huge hunk stays listenable).
  */
export function formatHunk(hunk: DiffHunk, index: number, total: number): string {
  const added = addedLines(hunk);
  const removed = removedLines(hunk);
  const fileName = hunk.file.split('/').pop() ?? hunk.file;
  const oldEnd = hunk.oldStart + Math.max(hunk.oldCount, 1) - 1;
  let out =
    `Change ${index + 1} of ${total}, file ${fileName}, ` +
    `old lines ${hunk.oldStart} to ${oldEnd}. ` +
    `Added ${added.length}, removed ${removed.length}.`;
  if (removed.length > 0) {
    const shown = removed.slice(0, MAX_SPOKEN_LINES);
    out += ` Removed: ${shown.join('; ')}${removed.length > MAX_SPOKEN_LINES ? '; and more' : ''}.`;
  }
  if (added.length > 0) {
    const shown = added.slice(0, MAX_SPOKEN_LINES);
    out += ` Added: ${shown.join('; ')}${added.length > MAX_SPOKEN_LINES ? '; and more' : ''}.`;
  }
  return out;
}

/**
  * Rebuild a minimal unified diff containing only this hunk, suitable
  * for `git apply --reverse` to revert exactly this hunk.
  */
export function buildHunkPatch(hunk: DiffHunk): string {
  const lines = [
    `diff --git a/${hunk.file} b/${hunk.file}`,
    `--- a/${hunk.file}`,
    `+++ b/${hunk.file}`,
    hunk.header,
    ...hunk.lines.map((l) => l.raw),
  ];
  return lines.join('\n') + '\n';
}

/** One-line spoken summary of a whole parsed diff. */
export function formatDiffSummary(hunks: DiffHunk[]): string {
  if (hunks.length === 0) {
    return 'No changes.';
  }
  const files = new Set(hunks.map((h) => h.file)).size;
  const noun = hunks.length === 1 ? 'change' : 'changes';
  const fileNoun = files === 1 ? 'file' : 'files';
  return `${hunks.length} ${noun} across ${files} ${fileNoun}.`;
}
