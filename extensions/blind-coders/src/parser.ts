/**
 * Voice command parser — pure TypeScript, no VS Code dependency.
 *
 * Turns a transcript ("open file auth", "go to line forty two") into a
 * typed Intent that commands.ts can execute. Because this module never
 * imports 'vscode', it is unit-testable with plain node (see
 * src/test/parser.test.ts) and reusable by the simulate-voice-command
 * path, which runs the exact same code as live speech.
 */

export type Intent =
  | { type: 'openFile'; name: string }
  | { type: 'goToLine'; line: number }
  | { type: 'goToSymbol'; name: string }
  | { type: 'readLine' }
  | { type: 'readSelection' }
  | { type: 'readFile' }
  | { type: 'readProblems' }
  | { type: 'nextError' }
  | { type: 'prevError' }
  | { type: 'run' }
  | { type: 'runTests' }
  | { type: 'build' }
  | { type: 'save' }
  | { type: 'closeEditor' }
  | { type: 'showTerminal' }
  | { type: 'toggleSidebar' }
  | { type: 'togglePanel' }
  | { type: 'dictate'; text: string }
  | { type: 'startTranslation' }
  | { type: 'stopTranslation' }
  | { type: 'stopListening' }
  | { type: 'unknown'; raw: string };

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
};

/**
 * Parse a number written as digits ("42") or words ("forty two",
 * "one hundred and twenty three", "two thousand and five").
 * Returns undefined when the text is not a number.
 */
export function parseNumber(text: string): number | undefined {
  const trimmed = text.trim().toLowerCase();
  if (/^\d+$/.test(trimmed)) {
    return parseInt(trimmed, 10);
  }
  const words = trimmed.split(/[\s-]+/).filter(Boolean);
  if (words.length === 0) {
    return undefined;
  }
  let result = 0;
  let current = 0;
  let seen = false;
  for (const word of words) {
    if (word === 'and') {
      continue;
    } else if (word in ONES) {
      current += ONES[word];
      seen = true;
    } else if (word in TENS) {
      current += TENS[word];
      seen = true;
    } else if (word === 'hundred') {
      current = (current || 1) * 100;
      seen = true;
    } else if (word === 'thousand') {
      result += (current || 1) * 1000;
      current = 0;
      seen = true;
    } else {
      return undefined;
    }
  }
  return seen ? result + current : undefined;
}

/** Strip wake words, politeness and punctuation so matching stays simple. */
export function normalizeTranscript(input: string): string {
  let text = input.trim().toLowerCase();
  text = text.replace(/[.!?]+$/, '');
  text = text.replace(/^(hey|okay|ok)\s+/, '');
  text = text.replace(/^blind coders\s+/, '');
  text = text.replace(/^please\s+/, '');
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

/** Parse one (already transcribed) voice command into an Intent. */
export function parseVoiceCommand(input: string): Intent {
  const raw = input.trim();
  const text = normalizeTranscript(raw);
  if (!text) {
    return { type: 'unknown', raw };
  }

  // --- Session control -------------------------------------------------
  if (text === 'stop listening' || text === 'stop') {
    return { type: 'stopListening' };
  }
  if (
    text === 'stop translating' ||
    text === 'stop translation' ||
    text === 'end translation'
  ) {
    return { type: 'stopTranslation' };
  }
  if (
    text === 'translate' ||
    text === 'start translating' ||
    text === 'start translation' ||
    text === 'translate this'
  ) {
    return { type: 'startTranslation' };
  }

  // --- Dictation ("dictate …" / "type …" / "insert …") ------------------
  const dictateMatch = text.match(/^(?:dictate|type|insert)\s+(.+)$/);
  if (dictateMatch) {
    return { type: 'dictate', text: dictateMatch[1].trim() };
  }

  // --- Terminal / panels (before "open …", so "open terminal" wins) -----
  if (
    text === 'open terminal' ||
    text === 'show terminal' ||
    text === 'go to terminal' ||
    text === 'toggle terminal'
  ) {
    return { type: 'showTerminal' };
  }
  if (
    text === 'toggle sidebar' ||
    text === 'hide sidebar' ||
    text === 'show sidebar' ||
    text === 'toggle file explorer' ||
    text === 'show file explorer'
  ) {
    return { type: 'toggleSidebar' };
  }
  if (
    text === 'toggle panel' ||
    text === 'hide panel' ||
    text === 'show panel' ||
    text === 'toggle bottom panel'
  ) {
    return { type: 'togglePanel' };
  }

  // --- Open a file ------------------------------------------------------
  const openMatch = text.match(/^open\s+(?:file\s+)?(.+)$/);
  if (openMatch) {
    const name = openMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'openFile', name };
    }
  }

  // --- Go to a line ------------------------------------------------------
  const lineMatch = text.match(
    /^(?:go to|goto|jump to|line)\s+(?:line\s+)?(.+)$/,
  );
  if (lineMatch) {
    const line = parseNumber(lineMatch[1]);
    if (line !== undefined) {
      return { type: 'goToLine', line };
    }
  }

  // --- Go to a symbol ----------------------------------------------------
  const symbolMatch = text.match(
    /^(?:go to|goto|jump to|find)\s+(?:function|symbol|method|class)\s+(.+)$/,
  );
  if (symbolMatch) {
    return { type: 'goToSymbol', name: symbolMatch[1].trim() };
  }

  // --- Reading -----------------------------------------------------------
  if (
    text === 'read line' ||
    text === 'read this line' ||
    text === 'read current line' ||
    text === 'read the line' ||
    text === "what's this line" ||
    text === 'what is this line'
  ) {
    return { type: 'readLine' };
  }
  if (
    text === 'read selection' ||
    text === 'read selected text' ||
    text === 'read this' ||
    text === 'read what i selected' ||
    text === 'read the selection'
  ) {
    return { type: 'readSelection' };
  }
  if (
    text === 'read file' ||
    text === 'read whole file' ||
    text === 'read the file' ||
    text === 'read entire file'
  ) {
    return { type: 'readFile' };
  }
  if (
    text === 'read errors' ||
    text === 'read problems' ||
    text === 'read the errors' ||
    text === 'read the problems' ||
    text === "what's wrong" ||
    text === 'what is wrong' ||
    text === 'show errors' ||
    text === 'show problems'
  ) {
    return { type: 'readProblems' };
  }
  if (text === 'next error' || text === 'next problem') {
    return { type: 'nextError' };
  }
  if (
    text === 'previous error' ||
    text === 'prev error' ||
    text === 'previous problem' ||
    text === 'prev problem'
  ) {
    return { type: 'prevError' };
  }

  // --- Run / test / build -------------------------------------------------
  if (
    text === 'run tests' ||
    text === 'run the tests' ||
    text === 'run test' ||
    text === 'test'
  ) {
    return { type: 'runTests' };
  }
  if (
    text === 'build' ||
    text === 'build project' ||
    text === 'build the project'
  ) {
    return { type: 'build' };
  }
  if (text === 'run' || text === 'run this' || text === 'run it' || text === 'run this file') {
    return { type: 'run' };
  }

  // --- File actions -------------------------------------------------------
  if (text === 'save' || text === 'save file' || text === 'save this file') {
    return { type: 'save' };
  }
  if (
    text === 'close' ||
    text === 'close file' ||
    text === 'close editor' ||
    text === 'close this file'
  ) {
    return { type: 'closeEditor' };
  }

  return { type: 'unknown', raw };
}
