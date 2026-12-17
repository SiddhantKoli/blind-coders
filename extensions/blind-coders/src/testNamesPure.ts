/**
 * Test-names outline reader — pure TypeScript, no VS Code
 * dependency.
 *
 * Answers "what tests are in this file" by reading the test
 * NAMES and their nesting out of the open file, so a blind
 * developer can hear what a test file actually tests as a
 * spoken outline without reading the code: suites
 * (describe/context, Python Test classes, Rust test modules)
 * with their cases nested inside, .skip/.only/.todo flags,
 * counts, duplicate names, and a loud warning when a focused
 * (.only) test would silently shrink a CI run.
 *
 * Heuristic, honestly: this is a text scan, not a parser and
 * never a test run. TypeScript/JavaScript describe/it/test
 * (including Playwright test.describe, .each tables and
 * xdescribe/fit spellings), Python class Test* / def test_*
 * with pytest skip/xfail marks, Go func TestX with t.Run
 * subtests, and Rust #[test] functions are recognised.
 * Dynamically generated names (loops, computed strings,
 * parameterised ids built at runtime) cannot be named and
 * are not invented; a name built from a template keeps its
 * placeholders. Nesting follows brace depth (indent for
 * Python), so braces inside strings or comments — blanked
 * before counting — do not fake a level.
 *
 * Test names are spoken, so they are treated as untrusted
 * text: secret-looking fragments (known key shapes, a
 * name=value secret assignment, a long opaque token) are
 * redacted and every name is length-capped before it can
 * reach speech.
 */

import { redactSecrets } from './redact';

export type TestNamesLanguage = 'en' | 'hi';

export type TestFlag = 'skip' | 'only' | 'todo' | 'xfail';

export interface TestNode {
  kind: 'suite' | 'case';
  /** Spoken name: redacted and length-capped. */
  name: string;
  /** Flag written on this node itself, if any. */
  flag?: TestFlag;
  /** Flag after inheriting from an enclosing suite. */
  effectiveFlag?: TestFlag;
  /** 1-based line where the suite/case starts. */
  line: number;
  children: TestNode[];
}

export interface TestNamesReport {
  /** Which syntax was read: 'js' | 'python' | 'go' | 'rust'. */
  syntax: string;
  roots: TestNode[];
  suiteCount: number;
  caseCount: number;
  skippedCount: number;
  onlyCount: number;
  todoCount: number;
  xfailCount: number;
  /** Case names used more than once, most repeated first. */
  duplicates: { name: string; count: number }[];
  /** The file was longer than the scan cap; say so. */
  truncated: boolean;
}

/** Suites spoken in one outline; the rest are counted. */
export const TEST_NAMES_SUITE_CAP = 15;
/** Cases spoken in one outline; the rest are counted. */
export const TEST_NAMES_CASE_CAP = 30;
/** Flagged names spoken per flag list; rest counted. */
export const TEST_NAMES_FLAG_CAP = 15;
/** Characters of one name that may be spoken. */
export const TEST_NAMES_NAME_CAP = 80;
/** Characters scanned per file; past this it is partial. */
export const TEST_NAMES_MAX_CHARS = 200_000;

interface RawEvent {
  kind: 'suite' | 'case';
  name: string;
  flag?: TestFlag;
  line: number;
  /** Brace depth (indent for Python) at the event start. */
  depth: number;
  index: number;
}

/**
 * A name safe to speak: known credential shapes and
 * secret assignments redacted, long opaque tokens removed,
 * whitespace collapsed, length capped.
 */
export function speakableTestName(raw: string): string {
  let name = redactSecrets(raw, []);
  name = name
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[redacted]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted]')
    .replace(/[\0-\x1f\x7f]/g, ' ');
  name = name.replace(
    /\b(api[_-]?key|secret|token|password|passwd|credential)s?\b\s*[:=]\s*\S+/gi,
    '$1 [redacted]',
  );
  // A long opaque token (hex/base64-ish, mixed classes) in a
  // test name is a pasted secret until proven otherwise.
  name = name.replace(/[A-Za-z0-9+/=_-]{24,}/g, (token) =>
    /[0-9]/.test(token) && /[A-Za-z]/.test(token)
      ? '[redacted]'
      : token,
  );
  name = name.replace(/\s+/g, ' ').trim();
  if (name.length > TEST_NAMES_NAME_CAP) {
    name = `${name.slice(0, TEST_NAMES_NAME_CAP - 1).trimEnd()}…`;
  }
  return name || '(unnamed test)';
}

/**
 * A file name safe to speak alongside the outline: the
 * same credential redaction as test names, control
 * characters removed, length capped. A token pasted into
 * a file name must not be read back (audit40 fuzz: the
 * format functions interpolated the name verbatim).
 */
export function speakableTestFileName(raw: string): string {
  let name = redactSecrets(raw, []);
  name = name
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[redacted]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted]')
    .replace(
      /\b(api[_-]?key|secret|token|password|passwd|credential)s?\b\s*[:=]\s*\S+/gi,
      '$1 [redacted]',
    )
    .replace(/[\0-\x1f\x7f]/g, '');
  const dot = name.indexOf('.');
  const stem = dot >= 0 ? name.slice(0, dot) : name;
  const rest = dot >= 0 ? name.slice(dot) : '';
  if (
    stem.length >= 24 &&
    /^[A-Za-z0-9+/=_-]+$/.test(stem) &&
    /[0-9]/.test(stem) &&
    /[a-z]/.test(stem) &&
    /[A-Z]/.test(stem)
  ) {
    name = `[redacted]${rest}`;
  }
  if (name.length > TEST_NAMES_NAME_CAP) {
    name = `${name.slice(0, TEST_NAMES_NAME_CAP - 1)}…`;
  }
  return name || '(unnamed file)';
}

/**
 * Line-start offsets, built once per scan. Counting
 * newlines from the top for every event was quadratic: a
 * 200k-char file of small tests took seconds (audit40).
 */
function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return starts;
}

/** 1-based line containing offset, by binary search. */
function lineAt(starts: number[], index: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (starts[mid] <= index) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low + 1;
}

/**
 * Blank comments and string contents (offsets preserved) so
 * brace depth and keyword scans are not fooled by braces or
 * test words inside strings/comments. Names are still read
 * from the original text at the same offsets.
 */
function maskCommentsAndStrings(text: string): string {
  const out = text.split('');
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1] ?? '';
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') {
        out[i] = ' ';
        i += 1;
      }
    } else if (ch === '/' && next === '*') {
      out[i] = ' ';
      out[i + 1] = ' ';
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] !== '\n') {
          out[i] = ' ';
        }
        i += 1;
      }
      if (i < text.length) {
        out[i] = ' ';
        out[i + 1] = ' ';
        i += 2;
      }
    } else if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out[i] = ' ';
      i += 1;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') {
          out[i] = ' ';
          if (i + 1 < text.length && text[i + 1] !== '\n') {
            out[i + 1] = ' ';
          }
          i += 2;
          continue;
        }
        if (text[i] === '\n' && quote !== '`') {
          break;
        }
        if (text[i] !== '\n') {
          out[i] = ' ';
        }
        i += 1;
      }
      if (i < text.length && text[i] === quote) {
        out[i] = ' ';
        i += 1;
      }
    } else {
      i += 1;
    }
  }
  return out.join('');
}

/** Brace depth before each offset, from masked text. */
function braceDepths(masked: string): number[] {
  const depths = new Array<number>(masked.length + 1);
  let depth = 0;
  for (let i = 0; i < masked.length; i += 1) {
    depths[i] = depth;
    if (masked[i] === '{') {
      depth += 1;
    } else if (masked[i] === '}') {
      depth = Math.max(0, depth - 1);
    }
  }
  depths[masked.length] = depth;
  return depths;
}

const JS_SUITES = new Set(['describe', 'context', 'suite', 'xdescribe', 'fdescribe']);
const JS_CASES = new Set([
  'it',
  'test',
  'spec',
  'specify',
  'xit',
  'xtest',
  'fit',
]);

function jsEvents(text: string): RawEvent[] {
  const starts = lineStarts(text);
  const masked = maskCommentsAndStrings(text);
  const depths = braceDepths(masked);
  const events: RawEvent[] = [];
  // describe/it/test/spec/context/suite (+ x/f spellings and
  // Playwright's test.describe), an optional .skip/.only/
  // .todo/.concurrent/.failing/.each(...) chain, then the
  // quoted name. The keyword must not be a property access
  // (obj.it) or part of a longer identifier.
  const pattern =
    /(?<![\w$.])(?:test\s*\.\s*)?(xdescribe|fdescribe|describe|context|suite|xit|xtest|fit|specify|spec|test|it)\b((?:\s*\.\s*(?:skip|only|todo|concurrent|failing|each\s*(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|`[^`]*`)))*)\s*\(\s*(['"`])((?:\\.|(?!\3)[^\\])*?)\3/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const keyword = match[1];
    // The keyword must survive masking (not sit in a comment
    // or string): masked text keeps code, blanks the rest.
    const keywordIndex = match.index + match[0].indexOf(keyword);
    if (masked[keywordIndex] !== keyword[0]) {
      continue;
    }
    const chain = match[2] ?? '';
    let flag: TestFlag | undefined;
    if (keyword.startsWith('x') && keyword.length > 1) {
      flag = 'skip';
    } else if (keyword.startsWith('f') && keyword.length > 1) {
      flag = 'only';
    }
    if (/\.skip\b/.test(chain)) {
      flag = 'skip';
    } else if (/\.only\b/.test(chain)) {
      flag = 'only';
    } else if (/\.todo\b/.test(chain)) {
      flag = 'todo';
    }
    // Mocha pending: it('name') with no callback is a todo.
    if (!flag) {
      const after = text.slice(pattern.lastIndex, pattern.lastIndex + 8);
      if (/^\s*\)/.test(after)) {
        flag = 'todo';
      }
    }
    events.push({
      kind: JS_SUITES.has(keyword) ? 'suite' : 'case',
      name: match[4].replace(/\\(.)/g, '$1'),
      flag,
      line: lineAt(starts, match.index),
      depth: depths[match.index] ?? 0,
      index: match.index,
    });
  }
  return events;
}

function pythonEvents(text: string): RawEvent[] {
  const events: RawEvent[] = [];
  const lines = text.split('\n');
  let pendingFlag: TestFlag | undefined;
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;
    const decorator = /^@([\w.]+)/.exec(trimmed);
    if (decorator) {
      const mark = decorator[1];
      if (/(^|\.)(skip|skipif|skipUnless)$/.test(mark)) {
        pendingFlag = 'skip';
      } else if (/(^|\.)xfail$/.test(mark)) {
        pendingFlag = 'xfail';
      }
      offset += line.length + 1;
      continue;
    }
    const cls = /^class\s+(Test\w*|\w+Test)\b/.exec(trimmed);
    const fn = /^(?:async\s+)?def\s+(test_\w+)\s*\(/.exec(trimmed);
    if (cls) {
      events.push({
        kind: 'suite',
        name: cls[1],
        flag: pendingFlag,
        line: i + 1,
        depth: indent,
        index: offset,
      });
    } else if (fn) {
      events.push({
        kind: 'case',
        name: fn[1],
        flag: pendingFlag,
        line: i + 1,
        depth: indent,
        index: offset,
      });
    }
    if (trimmed !== '' && !trimmed.startsWith('#')) {
      pendingFlag = undefined;
    }
    offset += line.length + 1;
  }
  return events;
}

function goEvents(text: string): RawEvent[] {
  const starts = lineStarts(text);
  const masked = maskCommentsAndStrings(text);
  const depths = braceDepths(masked);
  const events: RawEvent[] = [];
  const fnPattern =
    /(?<![\w$.])func\s+(?:\([^)]*\)\s*)?(Test\w+)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = fnPattern.exec(text)) !== null) {
    if (masked[match.index] !== 'f') {
      continue;
    }
    // t.Skip inside this function (before the next one)
    // marks the whole test skipped.
    const rest = text.slice(match.index, match.index + 4000);
    const nextFn = rest.slice(10).search(/\nfunc\s/);
    const body = nextFn >= 0 ? rest.slice(0, nextFn + 10) : rest;
    events.push({
      kind: 'case',
      name: match[1],
      flag: /\bt\.Skip(?:Now)?\s*\(/.test(body) ? 'skip' : undefined,
      line: lineAt(starts, match.index),
      depth: depths[match.index] ?? 0,
      index: match.index,
    });
  }
  const runPattern = /(?<![\w$.])t\s*\.\s*Run\s*\(\s*"((?:\\.|[^"\\])*)"/g;
  while ((match = runPattern.exec(text)) !== null) {
    if (masked[match.index] !== 't') {
      continue;
    }
    events.push({
      kind: 'case',
      name: match[1].replace(/\\(.)/g, '$1'),
      line: lineAt(starts, match.index),
      depth: depths[match.index] ?? 0,
      index: match.index,
    });
  }
  return events.sort((a, b) => a.index - b.index);
}

function rustEvents(text: string): RawEvent[] {
  const masked = maskCommentsAndStrings(text);
  const depths = braceDepths(masked);
  const events: RawEvent[] = [];
  const lines = text.split('\n');
  let isTest = false;
  let ignored = false;
  let cfgTest = false;
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (/^#\[.*\btest\b.*\]$/.test(trimmed) && !trimmed.includes('cfg')) {
      isTest = true;
    } else if (/^#\[ignore\b/.test(trimmed)) {
      ignored = true;
    } else if (/^#\[cfg\(test\)\]/.test(trimmed)) {
      cfgTest = true;
    } else {
      const fn = /^(?:pub\s+)?(?:async\s+)?fn\s+(\w+)\s*\(/.exec(trimmed);
      const mod = /^(?:pub\s+)?mod\s+(\w+)\s*\{/.exec(trimmed);
      if (fn && isTest) {
        events.push({
          kind: 'case',
          name: fn[1],
          flag: ignored ? 'skip' : undefined,
          line: i + 1,
          depth: depths[offset] ?? 0,
          index: offset,
        });
      } else if (mod && (cfgTest || /test/i.test(mod[1]))) {
        events.push({
          kind: 'suite',
          name: mod[1],
          line: i + 1,
          depth: depths[offset] ?? 0,
          index: offset,
        });
      }
      if (trimmed !== '' && !trimmed.startsWith('//')) {
        isTest = false;
        ignored = false;
        cfgTest = false;
      }
    }
    offset += lines[i].length + 1;
  }
  return events;
}

function syntaxFor(fileName: string, text: string): string {
  const lower = fileName.toLowerCase();
  if (/\.(py|pyi)$/.test(lower)) {
    return 'python';
  }
  if (/\.go$/.test(lower)) {
    return 'go';
  }
  if (/\.rs$/.test(lower)) {
    return 'rust';
  }
  if (/\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(lower)) {
    return 'js';
  }
  // Unknown extension: sniff, most specific first.
  if (/#\[(?:\w+::)?test\]/.test(text)) {
    return 'rust';
  }
  if (/\bfunc\s+Test\w+\s*\(/.test(text)) {
    return 'go';
  }
  if (/^\s*(?:async\s+)?def\s+test_\w+\s*\(/m.test(text)) {
    return 'python';
  }
  return 'js';
}

/** Extract the test outline of one file's text. */
export function analyseTestNames(
  text: string,
  fileName: string,
): TestNamesReport {
  const truncated = text.length > TEST_NAMES_MAX_CHARS;
  const scanned = truncated ? text.slice(0, TEST_NAMES_MAX_CHARS) : text;
  const syntax = syntaxFor(fileName, scanned);
  const events =
    syntax === 'python'
      ? pythonEvents(scanned)
      : syntax === 'go'
        ? goEvents(scanned)
        : syntax === 'rust'
          ? rustEvents(scanned)
          : jsEvents(scanned);

  // Nest by depth: an event belongs to the nearest earlier
  // suite whose own depth is shallower than the event's.
  const roots: TestNode[] = [];
  const stack: { node: TestNode; depth: number }[] = [];
  for (const event of events) {
    while (stack.length && stack[stack.length - 1].depth >= event.depth) {
      stack.pop();
    }
    const node: TestNode = {
      kind: event.kind,
      name: speakableTestName(event.name),
      flag: event.flag,
      line: event.line,
      children: [],
    };
    const parent = stack[stack.length - 1]?.node;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    if (event.kind === 'suite') {
      stack.push({ node, depth: event.depth });
    }
  }

  let suiteCount = 0;
  let caseCount = 0;
  let skippedCount = 0;
  let onlyCount = 0;
  let todoCount = 0;
  let xfailCount = 0;
  const nameCounts = new Map<string, { name: string; count: number }>();
  // Iterative walk: suites can nest thousands deep inside
  // the scan cap, and a recursive walk overflowed the stack
  // on such a file (audit40 fuzz, 8000 nested describes).
  const walkStack: { node: TestNode; inherited?: TestFlag }[] = roots
    .map((node) => ({ node }))
    .reverse();
  while (walkStack.length) {
    const { node, inherited } = walkStack.pop() as {
      node: TestNode;
      inherited?: TestFlag;
    };
    node.effectiveFlag = node.flag ?? inherited;
    if (node.kind === 'suite') {
      suiteCount += 1;
      for (let i = node.children.length - 1; i >= 0; i -= 1) {
        walkStack.push({
          node: node.children[i],
          inherited: node.effectiveFlag,
        });
      }
    } else {
      caseCount += 1;
      if (node.effectiveFlag === 'skip') {
        skippedCount += 1;
      } else if (node.effectiveFlag === 'only') {
        onlyCount += 1;
      } else if (node.effectiveFlag === 'todo') {
        todoCount += 1;
      } else if (node.effectiveFlag === 'xfail') {
        xfailCount += 1;
      }
      const key = node.name.toLowerCase();
      const seen = nameCounts.get(key);
      if (seen) {
        seen.count += 1;
      } else {
        nameCounts.set(key, { name: node.name, count: 1 });
      }
    }
  }
  const duplicates = [...nameCounts.values()]
    .filter((entry) => entry.count > 1)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    syntax,
    roots,
    suiteCount,
    caseCount,
    skippedCount,
    onlyCount,
    todoCount,
    xfailCount,
    duplicates,
    truncated,
  };
}

function flagWord(flag: TestFlag, language: TestNamesLanguage): string {
  if (language === 'hi') {
    return flag === 'skip'
      ? 'skipped'
      : flag === 'only'
        ? 'focused, only'
        : flag === 'todo'
          ? 'todo'
          : 'xfail';
  }
  return flag === 'skip'
    ? 'skipped'
    : flag === 'only'
      ? 'focused with only'
      : flag === 'todo'
        ? 'todo'
        : 'expected to fail';
}

function countsPhrase(
  report: TestNamesReport,
  language: TestNamesLanguage,
): string {
  const parts: string[] = [];
  if (report.skippedCount > 0) {
    parts.push(
      language === 'hi'
        ? `${report.skippedCount} skipped`
        : `${report.skippedCount} skipped`,
    );
  }
  if (report.onlyCount > 0) {
    parts.push(
      language === 'hi'
        ? `${report.onlyCount} focused (only)`
        : `${report.onlyCount} focused with only`,
    );
  }
  if (report.todoCount > 0) {
    parts.push(`${report.todoCount} todo`);
  }
  if (report.xfailCount > 0) {
    parts.push(
      language === 'hi'
        ? `${report.xfailCount} xfail`
        : `${report.xfailCount} expected to fail`,
    );
  }
  return parts.join(', ');
}

function onlyWarning(
  report: TestNamesReport,
  language: TestNamesLanguage,
): string {
  if (report.onlyCount === 0) {
    return '';
  }
  return language === 'hi'
    ? ' चेतावनी: focused (only) test मौजूद है — CI में सिर्फ़ वही चलेगा और बाकी tests चुपचाप छूट जाएँगे।'
    : ' Warning: a focused only test is present, so in CI only that test runs and the rest are silently skipped.';
}

function duplicateNote(
  report: TestNamesReport,
  language: TestNamesLanguage,
): string {
  if (report.duplicates.length === 0) {
    return '';
  }
  const listed = report.duplicates
    .slice(0, 5)
    .map((entry) => `"${entry.name}" (${entry.count} times)`)
    .join(', ');
  const rest = report.duplicates.length - Math.min(5, report.duplicates.length);
  const tail =
    rest > 0
      ? language === 'hi'
        ? `, और ${rest} और`
        : `, and ${rest} more`
      : '';
  return language === 'hi'
    ? ` Duplicate test names: ${listed}${tail}।`
    : ` Duplicate test names: ${listed}${tail}.`;
}

function partialNote(
  report: TestNamesReport,
  language: TestNamesLanguage,
): string {
  if (!report.truncated) {
    return '';
  }
  return language === 'hi'
    ? ' File बहुत बड़ी है, इसलिए सिर्फ़ पहला हिस्सा पढ़ा गया; गिनती अधूरी हो सकती है।'
    : ' The file is large, so only the first part was read; counts may be partial.';
}

function noTests(
  report: TestNamesReport,
  fileName: string,
  language: TestNamesLanguage,
): string {
  const base =
    language === 'hi'
      ? `${speakableTestFileName(fileName)} में कोई test नहीं मिला। मैं describe/it, Python के test_ functions, Go के Test functions और Rust के #[test] नाम पढ़ता हूँ; runtime पर बने नाम मुझे नहीं दिखते।`
      : `No tests found in ${speakableTestFileName(fileName)}. I read describe and it names, Python test_ functions, Go Test functions and Rust #[test] names; names generated at runtime are invisible to me.`;
  return base + partialNote(report, language);
}

interface OutlineBudget {
  suitesLeft: number;
  casesLeft: number;
  suitesHidden: number;
  casesHidden: number;
}

function countSubtree(node: TestNode): { suites: number; cases: number } {
  let suites = 0;
  let cases = 0;
  const stack: TestNode[] = [node];
  while (stack.length) {
    const current = stack.pop() as TestNode;
    if (current.kind === 'suite') {
      suites += 1;
    } else {
      cases += 1;
    }
    for (const child of current.children) {
      stack.push(child);
    }
  }
  return { suites, cases };
}

function renderNodes(
  nodes: TestNode[],
  budget: OutlineBudget,
  language: TestNamesLanguage,
): string[] {
  // Iterative rendering with an explicit frame stack: the
  // recursive form overflowed on deeply nested suites even
  // though the spoken budget caps what is rendered, because
  // it recursed before the budget could stop it (audit40).
  interface Frame {
    nodes: TestNode[];
    index: number;
    segments: string[];
    label?: string;
  }
  const stack: Frame[] = [{ nodes, index: 0, segments: [] }];
  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (frame.index >= frame.nodes.length) {
      stack.pop();
      if (!stack.length) {
        return frame.segments;
      }
      const segment = frame.segments.length
        ? `${frame.label}: ${frame.segments.join('; ')}`
        : `${frame.label}: (empty)`;
      stack[stack.length - 1].segments.push(segment);
      continue;
    }
    const node = frame.nodes[frame.index];
    frame.index += 1;
    if (node.kind === 'case') {
      if (budget.casesLeft <= 0) {
        budget.casesHidden += 1;
        continue;
      }
      budget.casesLeft -= 1;
      const flag = node.effectiveFlag
        ? ` (${flagWord(node.effectiveFlag, language)})`
        : '';
      frame.segments.push(`"${node.name}"${flag}`);
    } else if (budget.suitesLeft <= 0) {
      const sub = countSubtree(node);
      budget.suitesHidden += sub.suites;
      budget.casesHidden += sub.cases;
    } else {
      budget.suitesLeft -= 1;
      const flag = node.effectiveFlag
        ? ` (${flagWord(node.effectiveFlag, language)})`
        : '';
      stack.push({
        nodes: node.children,
        index: 0,
        segments: [],
        label: `suite "${node.name}"${flag}`,
      });
    }
  }
  return [];
}

/** "What tests are in this file" — the nested spoken outline. */
export function formatTestOutline(
  report: TestNamesReport,
  fileName: string,
  language: TestNamesLanguage = 'en',
): string {
  if (report.caseCount === 0 && report.suiteCount === 0) {
    return noTests(report, fileName, language);
  }
  const budget: OutlineBudget = {
    suitesLeft: TEST_NAMES_SUITE_CAP,
    casesLeft: TEST_NAMES_CASE_CAP,
    suitesHidden: 0,
    casesHidden: 0,
  };
  const outline = renderNodes(report.roots, budget, language).join('. ');
  const counts = countsPhrase(report, language);
  const head =
    language === 'hi'
      ? `${speakableTestFileName(fileName)} में ${report.caseCount} tests हैं, ${report.suiteCount} suites में${counts ? ` (${counts})` : ''}। Outline: ${outline}.`
      : `${speakableTestFileName(fileName)} has ${report.caseCount} ${report.caseCount === 1 ? 'test' : 'tests'} in ${report.suiteCount} ${report.suiteCount === 1 ? 'suite' : 'suites'}${counts ? ` (${counts})` : ''}. Outline: ${outline}.`;
  let remainder = '';
  if (budget.casesHidden > 0 || budget.suitesHidden > 0) {
    const bits: string[] = [];
    if (budget.suitesHidden > 0) {
      bits.push(
        language === 'hi'
          ? `${budget.suitesHidden} suites`
          : `${budget.suitesHidden} more ${budget.suitesHidden === 1 ? 'suite' : 'suites'}`,
      );
    }
    if (budget.casesHidden > 0) {
      bits.push(
        language === 'hi'
          ? `${budget.casesHidden} tests`
          : `${budget.casesHidden} more ${budget.casesHidden === 1 ? 'test' : 'tests'}`,
      );
    }
    remainder =
      language === 'hi'
        ? ` और ${bits.join(' और ')} नहीं सुनाए गए।`
        : ` Plus ${bits.join(' and ')} not read out.`;
  }
  return (
    head +
    remainder +
    duplicateNote(report, language) +
    onlyWarning(report, language) +
    partialNote(report, language)
  );
}

/** "How many tests are in this file" — counts and flags. */
export function formatTestCount(
  report: TestNamesReport,
  fileName: string,
  language: TestNamesLanguage = 'en',
): string {
  if (report.caseCount === 0 && report.suiteCount === 0) {
    return noTests(report, fileName, language);
  }
  const counts = countsPhrase(report, language);
  const base =
    language === 'hi'
      ? `${speakableTestFileName(fileName)} में कुल ${report.caseCount} tests हैं, ${report.suiteCount} suites में${counts ? `: ${counts}` : ', कोई skipped या focused नहीं'}।`
      : `${speakableTestFileName(fileName)} has ${report.caseCount} ${report.caseCount === 1 ? 'test' : 'tests'} in ${report.suiteCount} ${report.suiteCount === 1 ? 'suite' : 'suites'}${counts ? `: ${counts}` : ', none skipped or focused'}.`;
  return (
    base +
    duplicateNote(report, language) +
    onlyWarning(report, language) +
    partialNote(report, language)
  );
}

function flaggedCases(nodes: TestNode[], flag: TestFlag): TestNode[] {
  const out: TestNode[] = [];
  const stack: TestNode[] = [...nodes].reverse();
  while (stack.length) {
    const node = stack.pop() as TestNode;
    if (node.kind === 'case' && node.effectiveFlag === flag) {
      out.push(node);
    }
    for (let i = node.children.length - 1; i >= 0; i -= 1) {
      stack.push(node.children[i]);
    }
  }
  return out;
}

function flagList(
  report: TestNamesReport,
  flag: TestFlag,
  language: TestNamesLanguage,
): string {
  const cases = flaggedCases(report.roots, flag);
  if (cases.length === 0) {
    return '';
  }
  const listed = cases
    .slice(0, TEST_NAMES_FLAG_CAP)
    .map((node) => `"${node.name}"`)
    .join(', ');
  const rest = cases.length - Math.min(TEST_NAMES_FLAG_CAP, cases.length);
  const tail =
    rest > 0
      ? language === 'hi'
        ? `, और ${rest} और`
        : `, and ${rest} more`
      : '';
  const label =
    flag === 'skip'
      ? language === 'hi'
        ? 'Skipped'
        : 'Skipped'
      : flag === 'only'
        ? language === 'hi'
          ? 'Focused (only)'
          : 'Focused with only'
        : flag === 'todo'
          ? 'Todo'
          : language === 'hi'
            ? 'Xfail'
            : 'Expected to fail';
  return `${label}: ${cases.length}: ${listed}${tail}.`;
}

/** "Any skipped or focused tests here" — the flagged names. */
export function formatSkippedFocused(
  report: TestNamesReport,
  fileName: string,
  language: TestNamesLanguage = 'en',
): string {
  if (report.caseCount === 0 && report.suiteCount === 0) {
    return noTests(report, fileName, language);
  }
  const lists = (['only', 'skip', 'todo', 'xfail'] as TestFlag[])
    .map((flag) => flagList(report, flag, language))
    .filter(Boolean);
  if (lists.length === 0) {
    const base =
      language === 'hi'
        ? `${speakableTestFileName(fileName)} के ${report.caseCount} tests में कोई skipped, focused या todo test नहीं है।`
        : `None of the ${report.caseCount} tests in ${speakableTestFileName(fileName)} is skipped, focused or todo.`;
    return base + partialNote(report, language);
  }
  const head =
    language === 'hi'
      ? `${speakableTestFileName(fileName)} में flagged tests हैं। `
      : `${speakableTestFileName(fileName)} has flagged tests. `;
  return (
    head +
    lists.join(' ') +
    onlyWarning(report, language) +
    partialNote(report, language)
  );
}

export function formatNoFileForTestNames(
  language: TestNamesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है, इसलिए tests के नाम नहीं पढ़े जा सकते। पहले एक test file खोलिए।'
    : 'No file is open, so there are no test names to read. Open a test file first.';
}
