/**
 * Listening-budget summariser — pure TypeScript, no VS Code
 * dependency.
 *
 * A blind developer's scarcest resource is listening time, so
 * this summariser is built around a spoken budget: "summarise
 * this file in 30 seconds" must produce an answer that really
 * takes about 30 seconds to hear. Facts about the file are
 * extracted statically (name, language, size, top comment,
 * exports, functions and classes, imports, TODOs, error-prone
 * markers), ranked by importance, and packed into the word
 * budget for the stated speaking rate, dropping the
 * lowest-ranked facts first. Facts that do not fit become
 * continuation chunks, each within the same budget, so
 * "continue the summary" never dumps an unbounded remainder.
 *
 * Deterministic and offline: no AI, no code is run. This is
 * extractive, not semantic — it reports what is visibly in
 * the file and never guesses what the code means. Secret-
 * looking lines (password/token/key assignments, long opaque
 * blobs) are never included in any fact.
 */

export type ListenLanguage = 'en' | 'hi';

/**
 * Assumed speaking rates. English 150 words per minute is a
 * typical TTS pace; Hindi is stated slower at 120. Every
 * answer names its assumption, because a different voice or
 * rate changes the real time.
 */
export const LISTEN_WPM: Record<ListenLanguage, number> = {
  en: 150,
  hi: 120,
};

export const DEFAULT_BUDGET_SECONDS = 30;

/** Words as spoken: whitespace-separated tokens. */
export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** Seconds to hear `words` words at the stated rate. */
export function estimateSeconds(
  words: number,
  language: ListenLanguage = 'en',
): number {
  if (words <= 0) {
    return 0;
  }
  return (words / LISTEN_WPM[language]) * 60;
}

/** How many words fit in a budget of `seconds` seconds. */
export function maxWordsForBudget(
  seconds: number,
  language: ListenLanguage = 'en',
): number {
  if (seconds <= 0) {
    return 0;
  }
  return Math.floor((seconds * LISTEN_WPM[language]) / 60);
}

/** "about 2 minutes 5 seconds" / "लगभग 2 मिनट 5 सेकंड". */
export function formatDuration(
  seconds: number,
  language: ListenLanguage = 'en',
): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (language === 'hi') {
    if (minutes === 0) {
      return `लगभग ${rest} सेकंड`;
    }
    return rest === 0
      ? `लगभग ${minutes} मिनट`
      : `लगभग ${minutes} मिनट ${rest} सेकंड`;
  }
  if (minutes === 0) {
    return `about ${rest} second${rest === 1 ? '' : 's'}`;
  }
  const minutePart = `${minutes} minute${minutes === 1 ? '' : 's'}`;
  return rest === 0
    ? `about ${minutePart}`
    : `about ${minutePart} ${rest} second${rest === 1 ? '' : 's'}`;
}

/**
 * A line that must never be spoken: a password, token, key or
 * secret assignment, a bearer credential, or a long opaque
 * blob (hex/base64-looking run) that is almost certainly a
 * credential rather than a word.
 */
export function isSecretLookingLine(line: string): boolean {
  if (
    /\b(?:password|passwd|pwd|token|secret|api[_-]?key|private[_-]?key|access[_-]?key|client[_-]?secret|auth[_-]?token)\b\s*[:=]/i.test(
      line,
    )
  ) {
    return true;
  }
  if (/\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/i.test(line)) {
    return true;
  }
  if (/[A-Za-z0-9+/=_-]{32,}/.test(line)) {
    return true;
  }
  return false;
}

export interface ListenFact {
  /** Lower is more important; lowest-ranked facts drop first. */
  rank: number;
  en: string;
  hi: string;
}

const LANGUAGE_LABELS: Record<string, string> = {
  typescript: 'TypeScript',
  typescriptreact: 'TypeScript React',
  javascript: 'JavaScript',
  javascriptreact: 'JavaScript React',
  python: 'Python',
  java: 'Java',
  go: 'Go',
  rust: 'Rust',
  c: 'C',
  cpp: 'C++',
  csharp: 'C sharp',
  ruby: 'Ruby',
  php: 'PHP',
  swift: 'Swift',
  kotlin: 'Kotlin',
  dart: 'Dart',
  html: 'HTML',
  css: 'CSS',
  json: 'JSON',
  yaml: 'YAML',
  markdown: 'Markdown',
  shellscript: 'shell script',
  sql: 'SQL',
};

function languageLabel(languageId: string | undefined): string {
  if (!languageId) {
    return 'plain text';
  }
  return LANGUAGE_LABELS[languageId] ?? languageId;
}

function splitLines(text: string): string[] {
  if (!text) {
    return [];
  }
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function truncateWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) {
    return words.join(' ');
  }
  return `${words.slice(0, maxWords).join(' ')}…`;
}

/** The file's opening comment or docstring, cleaned and capped. */
function topComment(lines: string[]): string | undefined {
  const collected: string[] = [];
  let inBlock = false;
  let inDocstring: string | undefined;
  for (const rawLine of lines.slice(0, 20)) {
    const line = rawLine.trim();
    if (inDocstring) {
      if (line.includes(inDocstring)) {
        const before = line.split(inDocstring)[0].trim();
        if (before) {
          collected.push(before);
        }
        break;
      }
      if (line) {
        collected.push(line);
      }
      continue;
    }
    if (inBlock) {
      const end = line.indexOf('*/');
      const part = (end >= 0 ? line.slice(0, end) : line)
        .replace(/^\*+\s?/, '')
        .trim();
      if (part) {
        collected.push(part);
      }
      if (end >= 0) {
        break;
      }
      continue;
    }
    if (!line) {
      if (collected.length > 0) {
        break;
      }
      continue;
    }
    if (line.startsWith('#!')) {
      continue;
    }
    const docstring = /^("""|''')(.*)$/.exec(line);
    if (docstring) {
      const rest = docstring[2];
      if (rest.includes(docstring[1])) {
        const inner = rest.split(docstring[1])[0].trim();
        if (inner) {
          collected.push(inner);
        }
        break;
      }
      inDocstring = docstring[1];
      if (rest.trim()) {
        collected.push(rest.trim());
      }
      continue;
    }
    if (line.startsWith('/*')) {
      const rest = line.slice(2).replace(/^\*+/, '').trim();
      const end = rest.indexOf('*/');
      if (end >= 0) {
        const inner = rest.slice(0, end).trim();
        if (inner) {
          collected.push(inner);
        }
        break;
      }
      inBlock = true;
      if (rest) {
        collected.push(rest);
      }
      continue;
    }
    if (line.startsWith('//')) {
      collected.push(line.slice(2).trim());
      continue;
    }
    if (line.startsWith('#')) {
      collected.push(line.slice(1).trim());
      continue;
    }
    if (line.startsWith('<!--')) {
      const inner = line.replace(/^<!--/, '').replace(/-->$/, '').trim();
      if (inner) {
        collected.push(inner);
      }
      break;
    }
    break;
  }
  const joined = collected.filter(Boolean).join(' ').trim();
  if (!joined || isSecretLookingLine(joined)) {
    return undefined;
  }
  return truncateWords(joined, 20);
}

function uniqueInOrder(names: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const name of names) {
    if (name && !seen.has(name) && !isSecretLookingLine(name)) {
      seen.add(name);
      result.push(name);
    }
  }
  return result;
}

function cappedList(names: string[], cap: number, language: ListenLanguage): string {
  const shown = names.slice(0, cap).join(', ');
  const more = names.length - cap;
  if (more <= 0) {
    return shown;
  }
  return language === 'hi'
    ? `${shown} और ${more} और`
    : `${shown}, and ${more} more`;
}

/**
 * Ranked facts about a source file, most important first.
 * Only names, counts and the opening comment are kept; code
 * lines themselves are never quoted, and secret-looking
 * lines contribute nothing at all.
 */
export function extractListenFacts(
  fileName: string,
  languageId: string | undefined,
  text: string,
): ListenFact[] {
  const lines = splitLines(text);
  const label = languageLabel(languageId);
  const facts: ListenFact[] = [];

  if (lines.length === 0 || text.trim() === '') {
    facts.push({
      rank: 1,
      en: `${fileName} is an empty ${label} file, ${lines.length} lines.`,
      hi: `${fileName} एक खाली ${label} फ़ाइल है, ${lines.length} लाइनें।`,
    });
    return facts;
  }

  facts.push({
    rank: 1,
    en: `${fileName} is a ${label} file with ${lines.length} lines.`,
    hi: `${fileName} एक ${label} फ़ाइल है, ${lines.length} लाइनें।`,
  });

  const comment = topComment(lines);
  if (comment) {
    facts.push({
      rank: 2,
      en: `Opening comment: ${comment}`,
      hi: `शुरुआती टिप्पणी: ${comment}`,
    });
  }

  const safeLines = lines.filter((line) => !isSecretLookingLine(line));

  const exportsFound: string[] = [];
  const functions: string[] = [];
  const classes: string[] = [];
  const imports: string[] = [];
  let importCount = 0;
  let todoCount = 0;
  let fixmeCount = 0;
  let throwCount = 0;
  let catchCount = 0;
  let evalCount = 0;
  let suppressionCount = 0;
  let testCount = 0;

  for (const line of safeLines) {
    const trimmed = line.trim();
    todoCount += (line.match(/\bTODO\b/g) ?? []).length;
    fixmeCount += (line.match(/\b(?:FIXME|HACK|XXX)\b/g) ?? []).length;
    throwCount += (line.match(/\b(?:throw|raise)\b/g) ?? []).length;
    catchCount += (line.match(/\b(?:catch|except)\b/g) ?? []).length;
    evalCount += (line.match(/\b(?:eval|exec)\s*\(/g) ?? []).length;
    suppressionCount += (
      line.match(/@ts-ignore|@ts-nocheck|eslint-disable|:\s*any\b/g) ?? []
    ).length;
    if (/^\s*(?:describe|it|test)\s*\(/.test(line)) {
      testCount++;
    }

    const importMatch =
      /^\s*import\s+(?:[^'"]*\s+from\s+)?['"]([^'"]+)['"]/.exec(line) ??
      /^\s*from\s+([\w.]+)\s+import\b/.exec(line) ??
      /^\s*import\s+([\w.]+)/.exec(line) ??
      /require\(\s*['"]([^'"]+)['"]\s*\)/.exec(line) ??
      /^\s*#include\s*[<"]([^>"]+)[>"]/.exec(line) ??
      /^\s*use\s+([\w:]+)/.exec(line);
    if (importMatch) {
      importCount++;
      const moduleName = importMatch[1].trim();
      if (moduleName && !isSecretLookingLine(moduleName)) {
        imports.push(moduleName);
      }
    }

    const exportDecl =
      /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/.exec(
        line,
      );
    if (exportDecl) {
      exportsFound.push(exportDecl[1]);
    }
    const exportList = /^\s*export\s*\{([^}]+)\}/.exec(line);
    if (exportList) {
      for (const part of exportList[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/).pop()?.trim();
        if (name && /^[A-Za-z_$][\w$]*$/.test(name)) {
          exportsFound.push(name);
        }
      }
    }
    // Python public top-level defs/classes and Go exported funcs
    // are the file's public surface when there is no export word.
    const pythonPublic = /^(?:async\s+)?(?:def|class)\s+([A-Za-z]\w*)/.exec(line);
    if (pythonPublic && !pythonPublic[1].startsWith('_')) {
      exportsFound.push(pythonPublic[1]);
    }
    const goExported = /^func\s+(?:\([^)]*\)\s*)?([A-Z]\w*)\s*\(/.exec(line);
    if (goExported) {
      exportsFound.push(goExported[1]);
    }

    const classMatch =
      /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/.exec(
        line,
      ) ?? /^\s*(?:pub\s+)?struct\s+([A-Za-z_]\w*)/.exec(line);
    if (classMatch) {
      classes.push(classMatch[1]);
    }
    const functionMatch =
      /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/.exec(
        line,
      ) ??
      /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.exec(
        line,
      ) ??
      /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/.exec(line) ??
      /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/.exec(line) ??
      /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/.exec(line);
    if (functionMatch) {
      functions.push(functionMatch[1]);
    }
    void trimmed;
  }

  const exportNames = uniqueInOrder(exportsFound);
  if (exportNames.length > 0) {
    facts.push({
      rank: 3,
      en: `Exports or public symbols: ${cappedList(exportNames, 8, 'en')}.`,
      hi: `Exports या public symbols: ${cappedList(exportNames, 8, 'hi')}।`,
    });
  }

  const functionNames = uniqueInOrder(functions);
  const classNames = uniqueInOrder(classes);
  if (functionNames.length > 0 || classNames.length > 0) {
    const enParts: string[] = [];
    const hiParts: string[] = [];
    if (classNames.length > 0) {
      enParts.push(
        `${classNames.length} class${classNames.length === 1 ? '' : 'es'}: ${cappedList(classNames, 5, 'en')}`,
      );
      hiParts.push(`${classNames.length} classes: ${cappedList(classNames, 5, 'hi')}`);
    }
    if (functionNames.length > 0) {
      enParts.push(
        `${functionNames.length} function${functionNames.length === 1 ? '' : 's'}: ${cappedList(functionNames, 8, 'en')}`,
      );
      hiParts.push(
        `${functionNames.length} functions: ${cappedList(functionNames, 8, 'hi')}`,
      );
    }
    facts.push({
      rank: 4,
      en: `Defines ${enParts.join('; ')}.`,
      hi: `इसमें ${hiParts.join('; ')} हैं।`,
    });
  }

  if (importCount > 0) {
    const importNames = uniqueInOrder(imports);
    facts.push({
      rank: 5,
      en:
        importNames.length > 0
          ? `${importCount} import${importCount === 1 ? '' : 's'}: ${cappedList(importNames, 5, 'en')}.`
          : `${importCount} import${importCount === 1 ? '' : 's'}.`,
      hi:
        importNames.length > 0
          ? `${importCount} imports: ${cappedList(importNames, 5, 'hi')}।`
          : `${importCount} imports।`,
    });
  }

  if (todoCount > 0 || fixmeCount > 0) {
    const enParts: string[] = [];
    const hiParts: string[] = [];
    if (todoCount > 0) {
      enParts.push(`${todoCount} TODO${todoCount === 1 ? '' : 's'}`);
      hiParts.push(`${todoCount} TODO`);
    }
    if (fixmeCount > 0) {
      enParts.push(`${fixmeCount} FIXME-style marker${fixmeCount === 1 ? '' : 's'}`);
      hiParts.push(`${fixmeCount} FIXME जैसे markers`);
    }
    facts.push({
      rank: 6,
      en: `Open markers: ${enParts.join(' and ')}.`,
      hi: `खुले markers: ${hiParts.join(' और ')}।`,
    });
  }

  const errorPartsEn: string[] = [];
  const errorPartsHi: string[] = [];
  if (throwCount > 0) {
    errorPartsEn.push(`${throwCount} throw or raise`);
    errorPartsHi.push(`${throwCount} throw या raise`);
  }
  if (catchCount > 0) {
    errorPartsEn.push(`${catchCount} catch or except`);
    errorPartsHi.push(`${catchCount} catch या except`);
  }
  if (evalCount > 0) {
    errorPartsEn.push(`${evalCount} eval or exec`);
    errorPartsHi.push(`${evalCount} eval या exec`);
  }
  if (suppressionCount > 0) {
    errorPartsEn.push(`${suppressionCount} type or lint suppression`);
    errorPartsHi.push(`${suppressionCount} type या lint suppression`);
  }
  if (errorPartsEn.length > 0) {
    facts.push({
      rank: 7,
      en: `Error-prone markers: ${errorPartsEn.join(', ')}.`,
      hi: `त्रुटि-संभावित markers: ${errorPartsHi.join(', ')}।`,
    });
  }

  if (testCount > 0) {
    facts.push({
      rank: 8,
      en: `${testCount} test case${testCount === 1 ? '' : 's'} defined here.`,
      hi: `यहाँ ${testCount} test cases हैं।`,
    });
  }

  return facts.sort((a, b) => a.rank - b.rank);
}

export interface ListenSummaryPlan {
  /** Spoken chunks; every chunk fits the word budget. */
  chunks: string[];
  budgetSeconds: number;
  maxWords: number;
  language: ListenLanguage;
  factCount: number;
}

function firstFraming(
  fileName: string,
  budgetSeconds: number,
  language: ListenLanguage,
  defaulted: boolean,
): string {
  const rate = LISTEN_WPM[language];
  if (language === 'hi') {
    return defaulted
      ? `समय नहीं बताया, इसलिए ${fileName} का ${budgetSeconds} सेकंड सारांश, ${rate} शब्द प्रति मिनट मानकर।`
      : `${fileName} का ${budgetSeconds} सेकंड सारांश, ${rate} शब्द प्रति मिनट मानकर।`;
  }
  return defaulted
    ? `No budget stated, so a ${budgetSeconds}-second summary of ${fileName}, assuming ${rate} words per minute.`
    : `${budgetSeconds}-second summary of ${fileName}, assuming ${rate} words per minute.`;
}

function continuationFraming(fileName: string, language: ListenLanguage): string {
  return language === 'hi'
    ? `${fileName} का सारांश आगे।`
    : `Continuing the summary of ${fileName}.`;
}

function moreHint(language: ListenLanguage): string {
  return language === 'hi'
    ? 'और सुनने के लिए सारांश आगे सुनाओ कहें।'
    : 'Say continue the summary for more.';
}

/**
 * Pack ranked facts into budget-sized spoken chunks. Facts
 * are taken in rank order, so the lowest-ranked facts are
 * the ones dropped from the first chunk into continuations.
 * Framing and the "say continue" hint count against the
 * budget, so every chunk's word count is within it.
 */
export function buildListenSummary(input: {
  fileName: string;
  languageId?: string;
  text: string;
  budgetSeconds?: number;
  language?: ListenLanguage;
  defaulted?: boolean;
}): ListenSummaryPlan {
  const language = input.language ?? 'en';
  const budgetSeconds = input.budgetSeconds ?? DEFAULT_BUDGET_SECONDS;
  const maxWords = Math.max(10, maxWordsForBudget(budgetSeconds, language));
  const facts = extractListenFacts(input.fileName, input.languageId, input.text);
  const factTexts = facts.map((fact) => (language === 'hi' ? fact.hi : fact.en));

  const chunks: string[] = [];
  let index = 0;
  let first = true;
  while (index < factTexts.length) {
    const framing = first
      ? firstFraming(input.fileName, budgetSeconds, language, input.defaulted ?? false)
      : continuationFraming(input.fileName, language);
    const remainingWords = factTexts
      .slice(index)
      .reduce((sum, fact) => sum + countWords(fact), 0);
    const allFit = countWords(framing) + remainingWords <= maxWords;
    const hint = allFit ? '' : moreHint(language);
    let used = countWords(framing) + countWords(hint);
    const included: string[] = [];
    while (index < factTexts.length) {
      const factWords = countWords(factTexts[index]);
      if (used + factWords > maxWords) {
        break;
      }
      included.push(factTexts[index]);
      used += factWords;
      index++;
    }
    if (included.length === 0) {
      // One fact alone exceeds the budget: truncate it rather
      // than speak over budget or drop it silently.
      const room = Math.max(1, maxWords - used);
      included.push(truncateWords(factTexts[index], room));
      index++;
    }
    const stillMore = index < factTexts.length;
    chunks.push(
      [framing, ...included, stillMore ? hint : '']
        .filter(Boolean)
        .join(' '),
    );
    first = false;
  }
  if (chunks.length === 0) {
    chunks.push(
      firstFraming(input.fileName, budgetSeconds, language, input.defaulted ?? false),
    );
  }
  return { chunks, budgetSeconds, maxWords, language, factCount: facts.length };
}

/** Honest continuation endings, in the asker's language. */
export function formatNoSummaryInProgress(language: ListenLanguage = 'en'): string {
  return language === 'hi'
    ? 'कोई सारांश चल नहीं रहा है। पहले 30 सेकंड में सारांश दो कहें।'
    : 'No summary is in progress. Say summarise this file in 30 seconds first.';
}

export function formatSummaryDone(language: ListenLanguage = 'en'): string {
  return language === 'hi'
    ? 'बस इतना ही था, सारांश पूरा हो गया।'
    : 'That was everything; the summary is complete.';
}

export function formatNoFileForListen(language: ListenLanguage = 'en'): string {
  return language === 'hi'
    ? 'कोई फ़ाइल खुली नहीं है, इसलिए सारांश नहीं दे सकता।'
    : 'No file is open, so I cannot summarise or time it.';
}

/**
 * How long the active file (or selection) would take to hear
 * read aloud, with the rate assumption stated and the word
 * count a 30-second summary would fit.
 */
export function formatListeningTime(input: {
  fileName: string;
  scope: 'file' | 'selection';
  text: string;
  language?: ListenLanguage;
}): string {
  const language = input.language ?? 'en';
  const words = countWords(input.text);
  const lines = splitLines(input.text).length;
  const seconds = estimateSeconds(words, language);
  const rate = LISTEN_WPM[language];
  const summaryWords = maxWordsForBudget(DEFAULT_BUDGET_SECONDS, language);
  if (language === 'hi') {
    const what =
      input.scope === 'selection'
        ? 'चुने हुए हिस्से'
        : `${input.fileName}`;
    return `${what} को सुनने में ${formatDuration(seconds, 'hi')} लगेगा: ${lines} लाइनों में ${words} शब्द, ${rate} शब्द प्रति मिनट मानकर। 30 सेकंड के सारांश में लगभग ${summaryWords} शब्द आएँगे।`;
  }
  const what =
    input.scope === 'selection'
      ? 'The selection'
      : `Reading ${input.fileName} aloud`;
  return `${what} would take ${formatDuration(seconds, 'en')} to hear: ${words} words over ${lines} lines, assuming ${rate} words per minute. A 30-second summary would fit about ${summaryWords} words.`;
}
