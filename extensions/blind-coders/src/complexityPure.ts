/**
 * Code complexity reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A blind developer cannot glance at a file to see which
 * function is a monster, so this estimates per-function
 * cyclomatic complexity from the source text and ranks the
 * worst first. It is a heuristic, not a parse: there is no
 * AST. Strings and comments are blanked first (so a branch
 * keyword inside a string or comment counts for nothing),
 * then named functions are found by shape —
 *
 * - brace languages (TypeScript/JavaScript and friends):
 *   `function name(…) {…}`, `const name = (…) => {…}`,
 *   class/object methods `name(…) {…}`; the body is the
 *   brace-matched block. Anonymous callbacks passed inline
 *   (`items.map((x) => {…})`) are not named, so they are
 *   not listed separately; their branches count toward the
 *   enclosing named function.
 * - Python: `def name(…):` and the indented block under
 *   it; nesting comes from indentation, not braces.
 *
 * The score is 1 plus one per branch: if / else if / elif,
 * for, while, case, catch / except, `&&`, `||` (Python:
 * `and`, `or`) and ternary `? :`. A nested named function
 * is scored on its own; its branches do not inflate the
 * outer function's score, though its lines do count in the
 * outer function's length. Levels: score 5 or under is
 * simple, 6–10 moderate, 11–20 complex, over 20 very
 * complex. "Complex functions" means score above 10.
 *
 * Secret-looking lines (a password/token/key assignment
 * and friends) are blanked before any counting, so they
 * contribute nothing at all — and spoken output only ever
 * carries function names, line numbers and counts, never
 * line contents.
 */

export type ComplexityLanguage = 'en' | 'hi';

export type ComplexityLevel =
  | 'simple'
  | 'moderate'
  | 'complex'
  | 'very complex';

/** Score above this is "complex" (11+); at or below is not. */
export const COMPLEX_THRESHOLD = 10;

/** Most complex functions spoken in one list answer. */
export const COMPLEX_LIST_CAP = 8;

export interface FunctionComplexity {
  name: string;
  /** 1-based line of the function signature. */
  line: number;
  /** 1-based last line of the body. */
  endLine: number;
  /** Physical lines from signature to end, inclusive. */
  lengthLines: number;
  params: number;
  /** Branch points counted; score is branches + 1. */
  branches: number;
  score: number;
  /** Deepest block nesting inside the body (0 = flat). */
  maxNesting: number;
  level: ComplexityLevel;
}

export interface FileComplexity {
  /** Ranked worst first. */
  functions: FunctionComplexity[];
  functionCount: number;
  /** Mean score, one decimal; 0 when there are no functions. */
  averageScore: number;
  worst?: FunctionComplexity;
  /** Functions scoring above COMPLEX_THRESHOLD. */
  complexCount: number;
}

export function levelForScore(score: number): ComplexityLevel {
  if (score <= 5) {
    return 'simple';
  }
  if (score <= 10) {
    return 'moderate';
  }
  if (score <= 20) {
    return 'complex';
  }
  return 'very complex';
}

const SECRET_LINE =
  /\b(?:password|passwd|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|client[_-]?secret|credentials?|authorization)\b[^\n=:{]*[:=]/i;

/**
 * Blank strings and comments, preserving length and
 * newlines so line numbers and brace positions still line
 * up with the original. Secret-looking lines are blanked
 * whole, before anything is counted.
 */
function blankNoise(text: string, python: boolean): string {
  const lines = text.split('\n').map((line) =>
    SECRET_LINE.test(line) ? ' '.repeat(line.length) : line,
  );
  const src = lines.join('\n');
  const out = src.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to && i < out.length; i++) {
      if (out[i] !== '\n') {
        out[i] = ' ';
      }
    }
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1] ?? '';
    if (!python && ch === '/' && next === '/') {
      let end = src.indexOf('\n', i);
      if (end === -1) {
        end = src.length;
      }
      blank(i, end);
      i = end;
      continue;
    }
    if (!python && ch === '/' && next === '*') {
      const close = src.indexOf('*/', i + 2);
      const end = close === -1 ? src.length : close + 2;
      blank(i, end);
      i = end;
      continue;
    }
    if (python && ch === '#') {
      let end = src.indexOf('\n', i);
      if (end === -1) {
        end = src.length;
      }
      blank(i, end);
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'" || (!python && ch === '`')) {
      // Python triple-quoted strings span lines.
      const triple =
        python && src.startsWith(ch.repeat(3), i) ? ch.repeat(3) : undefined;
      let j = i + (triple ? 3 : 1);
      while (j < src.length) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (triple ? src.startsWith(triple, j) : src[j] === ch) {
          j += triple ? 3 : 1;
          break;
        }
        if (!triple && ch !== '`' && src[j] === '\n') {
          break; // unterminated string: stop at the line end
        }
        j++;
      }
      blank(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return out.join('');
}

function countMatches(text: string, pattern: RegExp): number {
  return [...text.matchAll(pattern)].length;
}

function countBranches(body: string, python: boolean): number {
  if (python) {
    return (
      countMatches(body, /\b(?:if|elif|for|while|except|case)\b/g) +
      countMatches(body, /\b(?:and|or)\b/g)
    );
  }
  return (
    countMatches(body, /\b(?:if|for|while|case|catch)\b/g) +
    countMatches(body, /&&|\|\|/g) +
    // Ternary `?`, but not `?.`, `??` or an optional `?:`.
    countMatches(body, /\?(?![.?:])/g)
  );
}

function countParams(paramText: string): number {
  const trimmed = paramText.trim();
  if (!trimmed) {
    return 0;
  }
  let depth = 0;
  let count = 1;
  for (const ch of trimmed) {
    if (ch === '(' || ch === '[' || ch === '{' || ch === '<') {
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}' || ch === '>') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ',' && depth === 0) {
      count++;
    }
  }
  return count;
}

interface RawFunction {
  name: string;
  /** Char offset of the signature start. */
  start: number;
  /** Char offset where the body starts (after `{` / `:`). */
  bodyStart: number;
  /** Char offset just past the body. */
  bodyEnd: number;
  params: number;
  /** Brace body, or an arrow expression body on one line. */
  braced: boolean;
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return starts;
}

function lineOf(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (starts[mid] <= offset) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo + 1;
}

/** Offset just past the `}` matching the `{` at `open`, or -1. */
function matchBrace(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') {
      depth++;
    } else if (text[i] === '}') {
      depth--;
      if (depth === 0) {
        return i + 1;
      }
    }
  }
  return -1;
}

/** Offset of the `)` matching the `(` at `open`, or -1. */
function matchParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') {
      depth++;
    } else if (text[i] === ')') {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

const NOT_METHOD = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'function',
  'else',
  'do',
  'new',
  'typeof',
  'await',
  'yield',
  'case',
]);

function findBraceFunctions(src: string): RawFunction[] {
  const found: RawFunction[] = [];
  const seenBodies = new Set<number>();

  const addBraced = (
    name: string,
    start: number,
    params: number,
    searchFrom: number,
  ) => {
    // The body brace must come before any `;` (a declaration
    // or overload signature has no body to score).
    let open = -1;
    for (let i = searchFrom; i < src.length; i++) {
      if (src[i] === '{') {
        open = i;
        break;
      }
      if (src[i] === ';' || src[i] === '}') {
        return;
      }
    }
    if (open === -1 || seenBodies.has(open)) {
      return;
    }
    const end = matchBrace(src, open);
    if (end === -1) {
      return;
    }
    seenBodies.add(open);
    found.push({
      name,
      start,
      bodyStart: open + 1,
      bodyEnd: end - 1,
      params,
      braced: true,
    });
  };

  // function name(params) {…} — also async/generator/anonymous.
  for (const m of src.matchAll(
    /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)?\s*\(/g,
  )) {
    const open = m.index + m[0].length - 1;
    const close = matchParen(src, open);
    if (close === -1) {
      continue;
    }
    addBraced(
      m[1] ?? 'anonymous',
      m.index,
      countParams(src.slice(open + 1, close)),
      close + 1,
    );
  }

  // const name = (params) => {…} / name = param => expr
  for (const m of src.matchAll(
    /(?:^|[;\n{]\s*)(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*(?:async\s*)?(\(|[A-Za-z_$][\w$]*\s*=>)/g,
  )) {
    const nameAt = m.index + m[0].indexOf(m[1]);
    if (m[2] === '(') {
      const open = m.index + m[0].length - 1;
      const close = matchParen(src, open);
      if (close === -1) {
        continue;
      }
      const arrow = /^\s*(?::[^={;\n]+)?=>/.exec(src.slice(close + 1));
      if (!arrow) {
        continue;
      }
      const after = close + 1 + arrow[0].length;
      addArrowBody(found, seenBodies, src, m[1], nameAt, countParams(src.slice(open + 1, close)), after);
    } else {
      const arrowAt = m.index + m[0].lastIndexOf('=>');
      addArrowBody(found, seenBodies, src, m[1], nameAt, 1, arrowAt + 2);
    }
  }

  // Class/object methods: name(params) [: type] {…} at a
  // line start (modifiers allowed). Calls end in `;` or
  // `)`, never a body brace, and keywords are excluded.
  for (const m of src.matchAll(
    /(?:^|[;{}])[ \t]*(?:(?:public|private|protected|static|readonly|abstract|override|async|get|set)\s+)*\*?\s*(#?[A-Za-z_$][\w$]*)\s*\(/gm,
  )) {
    if (NOT_METHOD.has(m[1])) {
      continue;
    }
    const open = m.index + m[0].length - 1;
    const close = matchParen(src, open);
    if (close === -1) {
      continue;
    }
    // Only a method if a body brace follows the signature
    // (allowing a return-type annotation) with no `;`,
    // `=` or `=>` in between.
    const between = src.slice(close + 1, close + 200);
    const braceAt = between.indexOf('{');
    if (braceAt === -1 || /[;=>]/.test(between.slice(0, braceAt))) {
      continue;
    }
    addBraced(
      m[1],
      m.index,
      countParams(src.slice(open + 1, close)),
      close + 1,
    );
  }

  return found;
}

function addArrowBody(
  found: RawFunction[],
  seenBodies: Set<number>,
  src: string,
  name: string,
  start: number,
  params: number,
  afterArrow: number,
): void {
  let i = afterArrow;
  while (i < src.length && /\s/.test(src[i])) {
    i++;
  }
  if (src[i] === '{') {
    if (seenBodies.has(i)) {
      return;
    }
    const end = matchBrace(src, i);
    if (end === -1) {
      return;
    }
    seenBodies.add(i);
    found.push({
      name,
      start,
      bodyStart: i + 1,
      bodyEnd: end - 1,
      params,
      braced: true,
    });
    return;
  }
  // Expression body: to the end of the line. Branches on
  // that line (a ternary, &&) still count.
  let end = src.indexOf('\n', i);
  if (end === -1) {
    end = src.length;
  }
  found.push({
    name,
    start,
    bodyStart: i,
    bodyEnd: end,
    params,
    braced: false,
  });
}

function indentOf(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === ' ') {
      width++;
    } else if (ch === '\t') {
      width += 4;
    } else {
      break;
    }
  }
  return width;
}

function findPythonFunctions(
  src: string,
  starts: number[],
): RawFunction[] {
  const lines = src.split('\n');
  const found: RawFunction[] = [];
  for (let li = 0; li < lines.length; li++) {
    const m = /^([ \t]*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(
      lines[li],
    );
    if (!m) {
      continue;
    }
    const defIndent = indentOf(lines[li]);
    const open = starts[li] + m[0].length - 1;
    const close = matchParen(src, open);
    if (close === -1) {
      continue;
    }
    // Body: following lines indented deeper than the def,
    // blank lines included; ends at the first dedent.
    let endLine = li;
    for (let j = li + 1; j < lines.length; j++) {
      if (lines[j].trim() === '') {
        continue;
      }
      if (indentOf(lines[j]) <= defIndent) {
        break;
      }
      endLine = j;
    }
    // A one-line body (`def f(): return 1`) lives on the
    // def line itself, after the colon.
    const colon = src.indexOf(':', close);
    const defLineEnd =
      li + 1 < starts.length ? starts[li + 1] - 1 : src.length;
    const oneLine =
      colon !== -1 && src.slice(colon + 1, defLineEnd).trim() !== '';
    found.push({
      name: m[2],
      start: starts[li],
      bodyStart: oneLine ? colon + 1 : (starts[li + 1] ?? src.length),
      bodyEnd: oneLine
        ? defLineEnd
        : endLine + 1 < starts.length
          ? starts[endLine + 1]
          : src.length,
      params: countParams(src.slice(open + 1, close)),
      braced: false,
    });
  }
  return found;
}

function maxBraceNesting(body: string): number {
  let depth = 0;
  let max = 0;
  for (const ch of body) {
    if (ch === '{') {
      depth++;
      max = Math.max(max, depth);
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
    }
  }
  return max;
}

function maxPythonNesting(body: string): number {
  const indents = body
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map(indentOf);
  if (indents.length === 0) {
    return 0;
  }
  const base = Math.min(...indents);
  const steps = indents
    .map((indent) => indent - base)
    .filter((diff) => diff > 0);
  const step = steps.length > 0 ? Math.min(...steps) : 4;
  return Math.round((Math.max(...indents) - base) / (step || 4));
}

export function isPythonSource(
  languageId: string | undefined,
  fileName: string | undefined,
): boolean {
  if (languageId) {
    return languageId === 'python';
  }
  return /\.pyw?$/i.test(fileName ?? '');
}

/**
 * Analyse source text. `python` picks indentation-based
 * bodies; otherwise brace-matched bodies are assumed
 * (TypeScript/JavaScript and similar).
 */
export function analyseComplexity(
  text: string,
  python = false,
): FileComplexity {
  const src = blankNoise(text, python);
  const starts = lineStarts(src);
  const raw = python
    ? findPythonFunctions(src, starts)
    : findBraceFunctions(src);
  // Widest first, so a nested function can be blanked out
  // of its outer function's branch/nesting count.
  const bySpan = [...raw].sort(
    (a, b) => b.bodyEnd - b.bodyStart - (a.bodyEnd - a.bodyStart),
  );
  const functions: FunctionComplexity[] = bySpan.map((fn) => {
    const chars = src.slice(fn.bodyStart, fn.bodyEnd).split('');
    for (const other of raw) {
      if (other === fn) {
        continue;
      }
      if (other.start >= fn.bodyStart && other.bodyEnd <= fn.bodyEnd) {
        for (
          let i = other.start - fn.bodyStart;
          i < other.bodyEnd - fn.bodyStart && i < chars.length;
          i++
        ) {
          if (chars[i] !== '\n') {
            chars[i] = ' ';
          }
        }
      }
    }
    const body = chars.join('');
    const branches = countBranches(body, python);
    const score = branches + 1;
    const line = lineOf(starts, fn.start);
    const endLine = lineOf(starts, Math.max(fn.start, fn.bodyEnd - 1));
    return {
      name: fn.name,
      line,
      endLine,
      lengthLines: endLine - line + 1,
      params: fn.params,
      branches,
      score,
      maxNesting: python ? maxPythonNesting(body) : maxBraceNesting(body),
      level: levelForScore(score),
    };
  });
  functions.sort(
    (a, b) =>
      b.score - a.score ||
      b.maxNesting - a.maxNesting ||
      b.lengthLines - a.lengthLines ||
      a.line - b.line,
  );
  const total = functions.reduce((sum, fn) => sum + fn.score, 0);
  return {
    functions,
    functionCount: functions.length,
    averageScore:
      functions.length === 0
        ? 0
        : Math.round((total / functions.length) * 10) / 10,
    worst: functions[0],
    complexCount: functions.filter((fn) => fn.score > COMPLEX_THRESHOLD)
      .length,
  };
}

const LEVEL_HI: Record<ComplexityLevel, string> = {
  simple: 'सरल',
  moderate: 'मध्यम',
  complex: 'जटिल',
  'very complex': 'बहुत जटिल',
};

function whyEn(fn: FunctionComplexity): string {
  return (
    `${fn.branches} branch${fn.branches === 1 ? '' : 'es'}, ` +
    `nesting ${fn.maxNesting} deep, ${fn.params} ` +
    `parameter${fn.params === 1 ? '' : 's'}, ${fn.lengthLines} ` +
    `line${fn.lengthLines === 1 ? '' : 's'} long`
  );
}

function whyHi(fn: FunctionComplexity): string {
  return (
    `${fn.branches} branches, nesting ${fn.maxNesting} गहरी, ` +
    `${fn.params} parameters, ${fn.lengthLines} lines लंबा`
  );
}

const HEURISTIC_EN =
  'This is a heuristic estimate from counting branches in ' +
  'the text, not a full parse.';
const HEURISTIC_HI =
  'यह text में branches गिनकर लगाया गया अनुमान है, पूरा parse नहीं है।';

export function formatNoFileForComplexity(
  language: ComplexityLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है, इसलिए complexity नहीं बता सकता।'
    : 'No file is open, so I cannot measure its complexity.';
}

function formatNoFunctions(
  fileName: string,
  language: ComplexityLanguage,
): string {
  return language === 'hi'
    ? `${fileName} में कोई named function नहीं मिला, इसलिए ` +
        `per-function complexity बताने को कुछ नहीं है। ${HEURISTIC_HI}`
    : `I found no named functions in ${fileName}, so there ` +
        `is no per-function complexity to report. ${HEURISTIC_EN}`;
}

export function formatFileComplexity(
  analysis: FileComplexity,
  fileName: string,
  language: ComplexityLanguage = 'en',
): string {
  if (!analysis.worst) {
    return formatNoFunctions(fileName, language);
  }
  const worst = analysis.worst;
  if (language === 'hi') {
    return (
      `${fileName} की complexity: ${analysis.functionCount} ` +
      `functions, औसत score ${analysis.averageScore}। सबसे ` +
      `जटिल ${worst.name} है, line ${worst.line} पर, score ` +
      `${worst.score} (${LEVEL_HI[worst.level]}): ${whyHi(worst)}। ` +
      `${analysis.complexCount} functions जटिल या उससे ऊपर हैं ` +
      `(score ${COMPLEX_THRESHOLD} से ज़्यादा)। ${HEURISTIC_HI}`
    );
  }
  return (
    `Complexity of ${fileName}: ${analysis.functionCount} ` +
    `function${analysis.functionCount === 1 ? '' : 's'}, average ` +
    `score ${analysis.averageScore}. Worst is ${worst.name} at ` +
    `line ${worst.line}, score ${worst.score} (${worst.level}): ` +
    `${whyEn(worst)}. ${analysis.complexCount} ` +
    `function${analysis.complexCount === 1 ? ' is' : 's are'} ` +
    `complex or worse (score above ${COMPLEX_THRESHOLD}). ` +
    HEURISTIC_EN
  );
}

export function formatMostComplex(
  analysis: FileComplexity,
  fileName: string,
  language: ComplexityLanguage = 'en',
): string {
  if (!analysis.worst) {
    return formatNoFunctions(fileName, language);
  }
  const worst = analysis.worst;
  if (language === 'hi') {
    return (
      `${fileName} का सबसे जटिल function ${worst.name} है, ` +
      `line ${worst.line} पर, score ${worst.score} ` +
      `(${LEVEL_HI[worst.level]}): ${whyHi(worst)}। ${HEURISTIC_HI}`
    );
  }
  return (
    `The most complex function in ${fileName} is ${worst.name} ` +
    `at line ${worst.line}, score ${worst.score} ` +
    `(${worst.level}): ${whyEn(worst)}. ${HEURISTIC_EN}`
  );
}

export function formatComplexFunctions(
  analysis: FileComplexity,
  fileName: string,
  language: ComplexityLanguage = 'en',
): string {
  if (!analysis.worst) {
    return formatNoFunctions(fileName, language);
  }
  const complex = analysis.functions.filter(
    (fn) => fn.score > COMPLEX_THRESHOLD,
  );
  if (complex.length === 0) {
    const worst = analysis.worst;
    return language === 'hi'
      ? `${fileName} में कोई function जटिल नहीं है: सबसे ऊँचा ` +
          `score ${worst.score} है (${worst.name}, line ` +
          `${worst.line}), और जटिल का मतलब score ` +
          `${COMPLEX_THRESHOLD} से ज़्यादा है। ${HEURISTIC_HI}`
      : `No function in ${fileName} is complex: the highest ` +
          `score is ${worst.score} (${worst.name} at line ` +
          `${worst.line}), and complex means a score above ` +
          `${COMPLEX_THRESHOLD}. ${HEURISTIC_EN}`;
  }
  const shown = complex.slice(0, COMPLEX_LIST_CAP);
  const rest = complex.length - shown.length;
  if (language === 'hi') {
    const list = shown
      .map(
        (fn) =>
          `${fn.name} line ${fn.line} पर, score ${fn.score} ` +
          `(${LEVEL_HI[fn.level]})`,
      )
      .join('; ');
    return (
      `${fileName} में ${complex.length} जटिल functions हैं ` +
      `(score ${COMPLEX_THRESHOLD} से ज़्यादा), सबसे जटिल पहले: ` +
      `${list}${rest > 0 ? `; और ${rest} और` : ''}। ${HEURISTIC_HI}`
    );
  }
  const list = shown
    .map(
      (fn) =>
        `${fn.name} at line ${fn.line}, score ${fn.score} ` +
        `(${fn.level})`,
    )
    .join('; ');
  return (
    `${complex.length} complex ` +
    `function${complex.length === 1 ? '' : 's'} in ${fileName} ` +
    `(score above ${COMPLEX_THRESHOLD}), worst first: ${list}` +
    `${rest > 0 ? `; and ${rest} more` : ''}. ${HEURISTIC_EN}`
  );
}
