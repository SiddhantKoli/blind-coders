/**
 * File-format info and safe conversion — pure TypeScript, no VS Code
 * dependency, unit-testable with plain node (see
 * src/test/fileFormat.test.ts). fileFormatHandlers.ts owns the editor
 * wiring and the preview-confirm flow.
 *
 * Detection reads the text itself: tabs vs spaces (with the space
 * width detected from the indent levels present, and mixed files
 * announced with per-kind line counts), LF vs CRLF (mixed counted),
 * final newline, and trailing-whitespace lines. Conversion plans are
 * minimal per-line edits of leading indentation or trailing
 * whitespace only — never anything inside a line — and lines that
 * start inside a detectable multiline string (template literal,
 * Python triple-quoted string) or a YAML block scalar are skipped,
 * because their leading/trailing whitespace is content, not layout.
 * In markdown, lines ending in two or more spaces are hard line
 * breaks, so trailing-whitespace trim skips and counts them instead
 * of silently joining paragraphs.
 */

export type FileFormatLanguage = 'en' | 'hi';

export interface IndentationInfo {
  kind: 'tabs' | 'spaces' | 'mixed' | 'none';
  /** Detected spaces per indent level, when space indents exist. */
  width?: number;
  /** Non-blank lines whose leading whitespace is only tabs. */
  tabLines: number;
  /** Non-blank lines whose leading whitespace is only spaces. */
  spaceLines: number;
  /** Non-blank lines whose leading whitespace mixes tabs and spaces. */
  mixedLines: number;
  /** tabLines + spaceLines + mixedLines. */
  indentedLines: number;
}

export interface LineEndingInfo {
  kind: 'lf' | 'crlf' | 'mixed' | 'none';
  lf: number;
  crlf: number;
  /** Lone carriage returns (old Mac style), counted separately. */
  cr: number;
}

export interface FileFormatInfo {
  /** Content lines; a final newline does not add an empty line. */
  lines: number;
  characters: number;
  /** UTF-8 byte size of the text. */
  bytes: number;
  indentation: IndentationInfo;
  lineEndings: LineEndingInfo;
  finalNewline: boolean;
  trailingWhitespaceLines: number;
  empty: boolean;
}

/** Split into line contents, discarding LF/CRLF/CR terminators. */
export function splitLines(text: string): string[] {
  if (text === '') {
    return [];
  }
  const parts = text.split(/\r\n|\r|\n/);
  // A trailing terminator ends the last line; it is not a new line.
  if (parts[parts.length - 1] === '') {
    parts.pop();
  }
  return parts;
}

/**
 * Spaces per indent level from the space-indent widths present.
 * Candidates are the common widths (2, 3, 4, 8) plus the smallest
 * width seen; the candidate dividing the most lines wins, ties go to
 * the larger candidate (4-and-8 is 4-space, not 2-space). Alignment
 * indents that fit no level simply do not vote for the winner.
 */
export function detectSpaceWidth(widths: number[]): number | undefined {
  const usable = widths.filter((w) => w > 0);
  if (usable.length === 0) {
    return undefined;
  }
  const smallest = Math.min(...usable);
  const candidates = [...new Set([2, 3, 4, 8, smallest])].filter(
    (c) => c >= 1 && c <= 8,
  );
  let best: number | undefined;
  let bestScore = -1;
  for (const candidate of candidates) {
    const score = usable.filter((w) => w % candidate === 0).length;
    if (score > bestScore || (score === bestScore && candidate > (best ?? 0))) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

export function detectIndentation(text: string): IndentationInfo {
  let tabLines = 0;
  let spaceLines = 0;
  let mixedLines = 0;
  const spaceWidths: number[] = [];
  for (const line of splitLines(text)) {
    if (line.trim() === '') {
      continue; // blank lines carry no indentation signal
    }
    const prefix = /^[ \t]+/.exec(line)?.[0] ?? '';
    if (prefix === '') {
      continue;
    }
    const hasTab = prefix.includes('\t');
    const hasSpace = prefix.includes(' ');
    if (hasTab && hasSpace) {
      mixedLines += 1;
    } else if (hasTab) {
      tabLines += 1;
    } else {
      spaceLines += 1;
      spaceWidths.push(prefix.length);
    }
  }
  const indentedLines = tabLines + spaceLines + mixedLines;
  const kinds =
    (tabLines > 0 ? 1 : 0) + (spaceLines > 0 ? 1 : 0) + (mixedLines > 0 ? 1 : 0);
  const kind =
    indentedLines === 0
      ? 'none'
      : kinds > 1 || mixedLines > 0
        ? 'mixed'
        : tabLines > 0
          ? 'tabs'
          : 'spaces';
  return {
    kind,
    width: detectSpaceWidth(spaceWidths),
    tabLines,
    spaceLines,
    mixedLines,
    indentedLines,
  };
}

export function detectLineEndings(text: string): LineEndingInfo {
  let lf = 0;
  let crlf = 0;
  let cr = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\r') {
      if (text[i + 1] === '\n') {
        crlf += 1;
        i += 1;
      } else {
        cr += 1;
      }
    } else if (text[i] === '\n') {
      lf += 1;
    }
  }
  const kinds = (lf > 0 ? 1 : 0) + (crlf > 0 ? 1 : 0) + (cr > 0 ? 1 : 0);
  const kind =
    kinds === 0 ? 'none' : kinds > 1 ? 'mixed' : crlf > 0 ? 'crlf' : 'lf';
  return { kind, lf, crlf, cr };
}

export function analyzeFileFormat(text: string): FileFormatInfo {
  const lines = splitLines(text);
  return {
    lines: lines.length,
    characters: text.length,
    bytes: new TextEncoder().encode(text).length,
    indentation: detectIndentation(text),
    lineEndings: detectLineEndings(text),
    finalNewline: text.endsWith('\n') || text.endsWith('\r'),
    trailingWhitespaceLines: lines.filter((line) => /[ \t]$/.test(line))
      .length,
    empty: text === '',
  };
}

// ---------------------------------------------------------------------------
// Conversion plans
// ---------------------------------------------------------------------------

export type FileFormatConversionKind =
  | 'indentToSpaces'
  | 'indentToTabs'
  | 'lineEndingsToLf'
  | 'lineEndingsToCrlf'
  | 'trimTrailingWhitespace';

export interface LineEdit {
  /** 0-based line index. */
  line: number;
  start: number;
  end: number;
  newText: string;
}

export interface ConversionPlan {
  kind: FileFormatConversionKind;
  /** Lines the conversion would change. */
  linesChanged: number;
  /** Indent width used (indentation conversions only). */
  width?: number;
  /** Lines skipped because their whitespace is string/block content. */
  skippedContentLines: number;
  /** Markdown hard-break lines skipped by trailing-whitespace trim. */
  skippedHardBreakLines: number;
  /** Minimal per-line edits (empty for line-ending conversions). */
  edits: LineEdit[];
  /** Target ending for line-ending conversions (setEndOfLine). */
  targetEol?: 'lf' | 'crlf';
}

export interface ConversionOptions {
  /** Indent width; defaults to the detected width, else 4. */
  width?: number;
  /** Editor language id, for markdown/YAML/Python-aware skipping. */
  languageId?: string;
}

/**
 * Lines that start inside a multiline string or YAML block scalar:
 * their whitespace is content. This is a scanner, not a parser —
 * template literals, Python triple quotes and YAML `|`/`>` blocks
 * are detected; `${}` nesting inside a template is not tracked, so
 * a backtick inside an interpolation can end the scan early. When in
 * doubt the line is left alone only if the scanner is sure it is
 * content; everything else converts by leading/trailing whitespace
 * alone, which cannot reach inside a one-line string.
 */
export function contentLines(
  lines: string[],
  languageId?: string,
): Set<number> {
  const skipped = new Set<number>();
  let state: 'template' | 'tripleSingle' | 'tripleDouble' | undefined;
  let yamlBlockIndent: number | undefined;
  const isYaml = languageId === 'yaml';
  const isPython = languageId === 'python';

  lines.forEach((line, index) => {
    if (yamlBlockIndent !== undefined) {
      const indent = /^[ ]*/.exec(line)?.[0].length ?? 0;
      if (line.trim() === '' || indent > yamlBlockIndent) {
        skipped.add(index);
        return;
      }
      yamlBlockIndent = undefined;
    }
    if (state !== undefined) {
      skipped.add(index);
    }
    // Scan for state changes, ignoring one-line strings and comments
    // so a backtick inside quotes or a comment starts nothing.
    let i = 0;
    while (i < line.length) {
      if (state === 'template') {
        if (line[i] === '\\') {
          i += 2;
          continue;
        }
        if (line[i] === '`') {
          state = undefined;
        }
        i += 1;
        continue;
      }
      if (state === 'tripleSingle' || state === 'tripleDouble') {
        const closer = state === 'tripleSingle' ? "'''" : '"""';
        if (line.startsWith(closer, i)) {
          state = undefined;
          i += 3;
          continue;
        }
        i += 1;
        continue;
      }
      if (isPython && (line.startsWith("'''", i) || line.startsWith('"""', i))) {
        state = line[i] === "'" ? 'tripleSingle' : 'tripleDouble';
        i += 3;
        continue;
      }
      if (line[i] === '`') {
        state = 'template';
        i += 1;
        continue;
      }
      if (line[i] === "'" || line[i] === '"') {
        const quote = line[i];
        i += 1;
        while (i < line.length && line[i] !== quote) {
          i += line[i] === '\\' ? 2 : 1;
        }
        i += 1;
        continue;
      }
      if (line.startsWith('//', i) || (isPython && line[i] === '#')) {
        break;
      }
      i += 1;
    }
    if (
      isYaml &&
      (/^\s*-\s*[|>][+-]?\d*\s*(?:#.*)?$/.test(line) ||
        /(?:^|\s)[^#]*:\s*[|>][+-]?\d*\s*(?:#.*)?$/.test(line))
    ) {
      yamlBlockIndent = /^[ ]*/.exec(line)?.[0].length ?? 0;
    }
  });
  return skipped;
}

/** Column a leading-whitespace prefix reaches, tabs at tab stops. */
function prefixColumn(prefix: string, width: number): number {
  let column = 0;
  for (const ch of prefix) {
    column =
      ch === '\t' ? column + (width - (column % width)) : column + 1;
  }
  return column;
}

function planIndentation(
  text: string,
  target: 'spaces' | 'tabs',
  options: ConversionOptions,
): ConversionPlan {
  const detected = detectIndentation(text);
  const width = Math.max(
    1,
    Math.min(8, Math.round(options.width ?? detected.width ?? 4)),
  );
  const lines = splitLines(text);
  const skipped = contentLines(lines, options.languageId);
  const edits: LineEdit[] = [];
  let skippedContentLines = 0;
  lines.forEach((line, index) => {
    if (line.trim() === '') {
      return; // blank lines are trailing whitespace, not indentation
    }
    const prefix = /^[ \t]+/.exec(line)?.[0] ?? '';
    if (prefix === '') {
      return;
    }
    const column = prefixColumn(prefix, width);
    const replacement =
      target === 'spaces'
        ? ' '.repeat(column)
        : '\t'.repeat(Math.floor(column / width)) +
          ' '.repeat(column % width);
    if (replacement === prefix) {
      return;
    }
    if (skipped.has(index)) {
      skippedContentLines += 1;
      return;
    }
    edits.push({ line: index, start: 0, end: prefix.length, newText: replacement });
  });
  return {
    kind: target === 'spaces' ? 'indentToSpaces' : 'indentToTabs',
    linesChanged: edits.length,
    width,
    skippedContentLines,
    skippedHardBreakLines: 0,
    edits,
  };
}

function planTrimTrailing(
  text: string,
  options: ConversionOptions,
): ConversionPlan {
  const lines = splitLines(text);
  const skipped = contentLines(lines, options.languageId);
  const isMarkdown = options.languageId === 'markdown';
  const edits: LineEdit[] = [];
  let skippedContentLines = 0;
  let skippedHardBreakLines = 0;
  lines.forEach((line, index) => {
    const trailing = /[ \t]+$/.exec(line)?.[0];
    if (!trailing) {
      return;
    }
    if (skipped.has(index)) {
      skippedContentLines += 1;
      return;
    }
    // Markdown: two or more trailing spaces after text are a hard
    // line break the author typed on purpose — keep and count them.
    if (isMarkdown && line.trim() !== '' && / {2,}$/.test(line)) {
      skippedHardBreakLines += 1;
      return;
    }
    edits.push({
      line: index,
      start: line.length - trailing.length,
      end: line.length,
      newText: '',
    });
  });
  return {
    kind: 'trimTrailingWhitespace',
    linesChanged: edits.length,
    skippedContentLines,
    skippedHardBreakLines,
    edits,
  };
}

export function planConversion(
  text: string,
  kind: FileFormatConversionKind,
  options: ConversionOptions = {},
): ConversionPlan {
  if (kind === 'indentToSpaces' || kind === 'indentToTabs') {
    return planIndentation(
      text,
      kind === 'indentToSpaces' ? 'spaces' : 'tabs',
      options,
    );
  }
  if (kind === 'trimTrailingWhitespace') {
    return planTrimTrailing(text, options);
  }
  const endings = detectLineEndings(text);
  const targetEol = kind === 'lineEndingsToLf' ? 'lf' : 'crlf';
  const linesChanged =
    targetEol === 'lf'
      ? endings.crlf + endings.cr
      : endings.lf + endings.cr;
  return {
    kind,
    linesChanged,
    skippedContentLines: 0,
    skippedHardBreakLines: 0,
    edits: [],
    targetEol,
  };
}

/** Apply planned line edits to text, preserving its line endings. */
export function applyLineEdits(text: string, edits: LineEdit[]): string {
  const parts = text.split(/(\r\n|\r|\n)/);
  for (const edit of edits) {
    const partIndex = edit.line * 2;
    const line = parts[partIndex] ?? '';
    parts[partIndex] =
      line.slice(0, edit.start) + edit.newText + line.slice(edit.end);
  }
  return parts.join('');
}

/** Convert every line ending in text to the target (pure form). */
export function convertLineEndingsText(
  text: string,
  target: 'lf' | 'crlf',
): string {
  return text.replace(/\r\n|\r|\n/g, target === 'lf' ? '\n' : '\r\n');
}

// ---------------------------------------------------------------------------
// Spoken formatting (English, and Hindi when asked in Hindi)
// ---------------------------------------------------------------------------

function linesWord(count: number, language: FileFormatLanguage): string {
  if (language === 'hi') {
    return count === 1 ? 'लाइन' : 'लाइनें';
  }
  return count === 1 ? 'line' : 'lines';
}

function indentationSummary(
  info: IndentationInfo,
  language: FileFormatLanguage,
): string {
  if (info.kind === 'none') {
    return language === 'hi'
      ? 'कोई इंडेंट की हुई लाइन नहीं है'
      : 'no indented lines';
  }
  if (info.kind === 'tabs') {
    return language === 'hi'
      ? `टैब इंडेंटेशन, ${info.tabLines} ${linesWord(info.tabLines, language)}`
      : `tab indentation, ${info.tabLines} ${linesWord(info.tabLines, language)}`;
  }
  if (info.kind === 'spaces') {
    return language === 'hi'
      ? `${info.width ?? '?'} स्पेस का इंडेंटेशन, ${info.spaceLines} ${linesWord(info.spaceLines, language)}`
      : `${info.width ?? '?'}-space indentation, ${info.spaceLines} ${linesWord(info.spaceLines, language)}`;
  }
  const parts: string[] = [];
  if (info.tabLines > 0) {
    parts.push(
      language === 'hi'
        ? `${info.tabLines} टैब वाली`
        : `${info.tabLines} with tabs`,
    );
  }
  if (info.spaceLines > 0) {
    parts.push(
      language === 'hi'
        ? `${info.spaceLines} स्पेस वाली`
        : `${info.spaceLines} with spaces`,
    );
  }
  if (info.mixedLines > 0) {
    parts.push(
      language === 'hi'
        ? `${info.mixedLines} दोनों वाली`
        : `${info.mixedLines} with both`,
    );
  }
  const widthNote =
    info.width !== undefined
      ? language === 'hi'
        ? `, स्पेस की चौड़ाई ${info.width} लगती है`
        : `, space width looks like ${info.width}`
      : '';
  return language === 'hi'
    ? `मिला-जुला इंडेंटेशन: ${parts.join(', ')}${widthNote}`
    : `mixed indentation: ${parts.join(', ')}${widthNote}`;
}

function lineEndingSummary(
  info: LineEndingInfo,
  language: FileFormatLanguage,
): string {
  if (info.kind === 'none') {
    return language === 'hi' ? 'कोई लाइन एंडिंग नहीं' : 'no line endings';
  }
  if (info.kind === 'mixed') {
    const crNote =
      info.cr > 0
        ? language === 'hi'
          ? `, ${info.cr} अकेले CR`
          : `, ${info.cr} lone CR`
        : '';
    return language === 'hi'
      ? `मिली-जुली लाइन एंडिंग: ${info.lf} LF, ${info.crlf} CRLF${crNote}`
      : `mixed line endings: ${info.lf} LF, ${info.crlf} CRLF${crNote}`;
  }
  const label = info.kind === 'crlf' ? 'CRLF' : 'LF';
  const count = info.kind === 'crlf' ? info.crlf : info.lf;
  return language === 'hi'
    ? `${label} लाइन एंडिंग, ${count} ${linesWord(count, language)}`
    : `${label} line endings, ${count} ${linesWord(count, language)}`;
}

/** "What indentation does this file use" — the spoken answer. */
export function formatIndentation(
  fileName: string,
  info: IndentationInfo,
  language: FileFormatLanguage = 'en',
): string {
  if (language === 'hi') {
    if (info.kind === 'none') {
      return `${fileName} में कोई इंडेंट की हुई लाइन नहीं है, इसलिए इंडेंटेशन पता नहीं चलता।`;
    }
    return `${fileName} में ${indentationSummary(info, language)} है।`;
  }
  if (info.kind === 'none') {
    return `${fileName} has no indented lines, so there is no indentation to detect.`;
  }
  return `${fileName} uses ${indentationSummary(info, language)}.`;
}

/** "What line endings" — the spoken answer. */
export function formatLineEndings(
  fileName: string,
  info: LineEndingInfo,
  language: FileFormatLanguage = 'en',
): string {
  if (language === 'hi') {
    if (info.kind === 'none') {
      return `${fileName} में अभी कोई लाइन एंडिंग नहीं है।`;
    }
    return `${fileName} में ${lineEndingSummary(info, language)} है।`;
  }
  if (info.kind === 'none') {
    return `${fileName} has no line endings yet.`;
  }
  return `${fileName} uses ${lineEndingSummary(info, language)}.`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} kilobytes`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} megabytes`;
}

export interface FileInfoMeta {
  fileName: string;
  languageId: string;
  /** Editor-reported encoding; undefined is spoken as unknown. */
  encoding?: string;
}

/** "File info" — language, size, encoding, format facts, spoken. */
export function formatFileInfo(
  meta: FileInfoMeta,
  info: FileFormatInfo,
  language: FileFormatLanguage = 'en',
): string {
  const encoding = meta.encoding?.trim() ? meta.encoding.trim() : undefined;
  if (language === 'hi') {
    if (info.empty) {
      return (
        `${meta.fileName} खाली है। भाषा ${meta.languageId}, ` +
        `एन्कोडिंग ${encoding ?? 'पता नहीं'}।`
      );
    }
    return (
      `${meta.fileName}: भाषा ${meta.languageId}, ${info.lines} ` +
      `${linesWord(info.lines, language)}, आकार ${formatSize(info.bytes)}, ` +
      `एन्कोडिंग ${encoding ?? 'पता नहीं'}, ` +
      `${indentationSummary(info.indentation, language)}, ` +
      `${lineEndingSummary(info.lineEndings, language)}, ` +
      `आखिरी newline ${info.finalNewline ? 'है' : 'नहीं है'}, ` +
      `${info.trailingWhitespaceLines} ${linesWord(info.trailingWhitespaceLines, language)} पर trailing whitespace है।`
    );
  }
  if (info.empty) {
    return (
      `${meta.fileName} is empty. Language ${meta.languageId}, ` +
      `encoding ${encoding ?? 'unknown'}.`
    );
  }
  return (
    `${meta.fileName}: language ${meta.languageId}, ${info.lines} ` +
    `${linesWord(info.lines, language)}, size ${formatSize(info.bytes)}, ` +
    `encoding ${encoding ?? 'unknown'}, ` +
    `${indentationSummary(info.indentation, language)}, ` +
    `${lineEndingSummary(info.lineEndings, language)}, ` +
    `final newline ${info.finalNewline ? 'yes' : 'no'}, ` +
    `${info.trailingWhitespaceLines} ${linesWord(info.trailingWhitespaceLines, language)} with trailing whitespace.`
  );
}

function conversionLabel(
  plan: ConversionPlan,
  language: FileFormatLanguage,
): string {
  switch (plan.kind) {
    case 'indentToSpaces':
      return language === 'hi'
        ? `इंडेंटेशन स्पेस में, चौड़ाई ${plan.width}`
        : `indentation to spaces, width ${plan.width}`;
    case 'indentToTabs':
      return language === 'hi'
        ? `इंडेंटेशन टैब में, चौड़ाई ${plan.width}`
        : `indentation to tabs, width ${plan.width}`;
    case 'lineEndingsToLf':
      return language === 'hi' ? 'लाइन एंडिंग LF' : 'line endings to LF';
    case 'lineEndingsToCrlf':
      return language === 'hi' ? 'लाइन एंडिंग CRLF' : 'line endings to CRLF';
    case 'trimTrailingWhitespace':
      return language === 'hi'
        ? 'trailing whitespace हटाना'
        : 'trim trailing whitespace';
  }
}

function skippedNote(
  plan: ConversionPlan,
  language: FileFormatLanguage,
  tense: 'future' | 'past' | 'present' = 'future',
): string {
  const notes: string[] = [];
  if (plan.skippedContentLines > 0) {
    notes.push(
      language === 'hi'
        ? `${plan.skippedContentLines} ${linesWord(plan.skippedContentLines, language)} string या block के अंदर होने से ${tense === 'past' ? 'छोड़ी गईं' : 'छोड़ी जाएंगी'}`
        : `${plan.skippedContentLines} ${linesWord(plan.skippedContentLines, language)} inside strings or blocks ${tense === 'past' ? 'were' : 'will be'} skipped`,
    );
  }
  if (plan.skippedHardBreakLines > 0) {
    notes.push(
      language === 'hi'
        ? `${plan.skippedHardBreakLines} markdown hard-break ${linesWord(plan.skippedHardBreakLines, language)} ${tense === 'past' ? 'रखी गईं' : 'रखी जाएंगी'}`
        : `${plan.skippedHardBreakLines} markdown hard-break ${linesWord(plan.skippedHardBreakLines, language)} ${tense === 'past' ? 'were' : 'will be'} kept`,
    );
  }
  return notes.length > 0 ? ` ${notes.join('. ')}.` : '';
}

/** The preview spoken before any conversion touches the file. */
export function formatConversionPreview(
  plan: ConversionPlan,
  fileName: string,
  language: FileFormatLanguage = 'en',
): string {
  if (language === 'hi') {
    return (
      `प्रीव्यू: ${fileName} में ${conversionLabel(plan, language)}। ` +
      `${plan.linesChanged} ${linesWord(plan.linesChanged, language)} बदलेंगी।` +
      `${skippedNote(plan, language)} अभी कुछ नहीं बदला है। ` +
      'लगाने के लिए हाँ कहें, रद्द करने के लिए नहीं। ' +
      'यह एक ही edit है, वापस लेने के लिए undo कहें।'
    );
  }
  return (
    `Preview: convert ${conversionLabel(plan, language)} in ${fileName}. ` +
    `${plan.linesChanged} ${linesWord(plan.linesChanged, language)} would change.` +
    `${skippedNote(plan, language)} Nothing has changed yet. ` +
    'Say yes to apply, or no to cancel. ' +
    'It is one edit, so say undo to take it back.'
  );
}

/** Spoken when a conversion would change nothing — no preview. */
export function formatNothingToConvert(
  plan: ConversionPlan,
  fileName: string,
  language: FileFormatLanguage = 'en',
): string {
  if (language === 'hi') {
    return (
      `${fileName} में ${conversionLabel(plan, language)} के लिए कुछ बदलना नहीं है।` +
      `${skippedNote(plan, language)} कुछ नहीं बदला।`
    );
  }
  return (
    `Nothing to change in ${fileName} for ${conversionLabel(plan, language)}.` +
    `${skippedNote(plan, language)} Nothing was changed.`
  );
}

export function formatConversionDone(
  plan: ConversionPlan,
  fileName: string,
  language: FileFormatLanguage = 'en',
): string {
  if (language === 'hi') {
    return (
      `हो गया: ${fileName} में ${conversionLabel(plan, language)}, ` +
      `${plan.linesChanged} ${linesWord(plan.linesChanged, language)} बदलीं।` +
      `${skippedNote(plan, language, 'past')} वापस लेने के लिए undo कहें।`
    );
  }
  return (
    `Done: converted ${conversionLabel(plan, language)} in ${fileName}, ` +
    `${plan.linesChanged} ${linesChangedWord(plan.linesChanged)}.` +
    `${skippedNote(plan, language, 'past')} Say undo to take it back.`
  );
}

function linesChangedWord(count: number): string {
  return count === 1 ? 'line changed' : 'lines changed';
}

export function formatConversionCancelled(
  language: FileFormatLanguage = 'en',
): string {
  return language === 'hi'
    ? 'रूपांतरण रद्द कर दिया। कुछ नहीं बदला।'
    : 'Conversion cancelled. Nothing was changed.';
}

export function formatNoPendingConversion(
  language: FileFormatLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई रूपांतरण प्रीव्यू इंतज़ार नहीं कर रहा है।'
    : 'No conversion preview is waiting.';
}

export function formatConversionStale(
  fileName: string,
  language: FileFormatLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} प्रीव्यू के बाद बदल गया है, इसलिए मैंने कुछ नहीं लगाया। फिर से पूछें।`
    : `${fileName} changed since the preview, so I applied nothing. Ask again for a fresh preview.`;
}

export function formatFileFormatNoEditor(
  language: FileFormatLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई फाइल खुली नहीं है। पहले कोई फाइल खोलें, फिर उसका फॉर्मेट पूछें।'
    : 'No file is open. Open a file first, then ask about its format.';
}
