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
  | { type: 'continueReading' }
  | { type: 'readTerminal' }
  | { type: 'readTerminalAll' }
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
  | { type: 'generateCode'; request: string }
  | { type: 'startTranslation'; targetLanguage?: string }
  | { type: 'stopTranslation' }
  | { type: 'cloneVoice' }
  | { type: 'stopListening' }
  | { type: 'setBreakpoint' }
  | { type: 'removeBreakpoint' }
  | { type: 'listBreakpoints' }
  | { type: 'startDebugging' }
  | { type: 'debugStep'; step: 'over' | 'into' | 'out' }
  | { type: 'debugContinue' }
  | { type: 'debugValue'; name: string }
  | { type: 'stopDebugging' }
  | { type: 'gitStatus' }
  | { type: 'gitCommit'; message: string }
  | { type: 'gitPush' }
  | { type: 'gitCheckout'; branch: string }
  | { type: 'gitBranch' }
  | { type: 'fileOutline' }
  | { type: 'explainFunction' }
  | { type: 'findUsages'; name?: string }
  | { type: 'explainError' }
  | { type: 'explainWithMuse' }
  | { type: 'askMuseAboutError' }
  | { type: 'renameSymbol'; newName: string; expectedOldName?: string }
  | { type: 'extractFunction'; name?: string }
  | { type: 'findAll'; text: string; scope: 'file' | 'workspace' }
  | { type: 'replace'; from: string; to: string; scope: 'file' | 'workspace' }
  | { type: 'confirmReplace' }
  | { type: 'cancelReplace' }
  | { type: 'selectLines'; direction: 'next' | 'previous'; count: number }
  | { type: 'selectOccurrences'; text: string }
  | {
      type: 'insertSnippet';
      kind: 'forLoop' | 'reactComponent' | 'function' | 'class';
      name?: string;
    }
  | { type: 'readTestResults' }
  | { type: 'reviewDiff' }
  | { type: 'nextDiffHunk' }
  | { type: 'prevDiffHunk' }
  | { type: 'approveDiffHunk' }
  | { type: 'undoDiffHunk' }
  | { type: 'setConditionalBreakpoint'; condition: string }
  | { type: 'listConditionalBreakpoints' }
  | { type: 'removeBreakpointCondition' }
  | { type: 'highContrastOn' }
  | { type: 'highContrastOff' }
  | { type: 'fontSizeBigger' }
  | { type: 'fontSizeSmaller' }
  | { type: 'wordWrapOn' }
  | { type: 'wordWrapOff' }
  | { type: 'screenReaderOn' }
  | { type: 'screenReaderOff' }
  | { type: 'readForBraille' }
  | { type: 'teachCommand' }
  | { type: 'teachMacro'; phrase: string; actionsText: string }
  | { type: 'listMacros' }
  | { type: 'forgetMacro'; phrase: string }
  | { type: 'runMacro'; phrase: string }
  | { type: 'unknown'; raw: string };

/**
  * Minimal shape of a user-taught macro, kept here so the parser never
  * imports the macro module (which imports the parser for collision
  * checks — importing back would be a cycle).
  */
export interface MacroLike {
  phrase: string;
}

/**
  * Spoken language names (and ISO codes) -> ISO 639-1 codes, for
  * "translate to <language>". Only languages Gradium documents support are
  * listed; an unknown name resolves to undefined and the caller falls back
  * to the configured default target language.
  */
export const LANGUAGE_NAMES: Record<string, string> = {
  hindi: 'hi',
  english: 'en',
  spanish: 'es',
  french: 'fr',
  german: 'de',
  tamil: 'ta',
  telugu: 'te',
  bengali: 'bn',
  marathi: 'mr',
  gujarati: 'gu',
  punjabi: 'pa',
  kannada: 'kn',
  malayalam: 'ml',
  urdu: 'ur',
  portuguese: 'pt',
  italian: 'it',
  japanese: 'ja',
  korean: 'ko',
  chinese: 'zh',
  mandarin: 'zh',
  arabic: 'ar',
  russian: 'ru',
  dutch: 'nl',
  swedish: 'sv',
  turkish: 'tr',
  vietnamese: 'vi',
  thai: 'th',
  indonesian: 'id',
};

/** Resolve a spoken language name or ISO code to an ISO code, or undefined. */
export function resolveLanguageName(name: string): string | undefined {
  const key = name.trim().toLowerCase();
  if (LANGUAGE_NAMES[key]) {
    return LANGUAGE_NAMES[key];
  }
  // Accept a bare ISO code ("translate to hi") when it is one we know.
  if (/^[a-z]{2,3}$/.test(key) && Object.values(LANGUAGE_NAMES).includes(key)) {
    return key;
  }
  return undefined;
}

/**
  * Hindi command words — exact Hindi phrase -> existing intent.
  *
  * Command words only, not translation: a Hindi speaker says "सहेजो" and
  * the editor saves, the same as English "save". Translation pairs
  * (Hindi speech -> English speech) live separately in gradium.ts.
  * Both common spellings are listed where they differ (फ़ाइल/फाइल,
  * पाँच/पांच); parameterized commands (open a file by name, go to a line)
  * are regexes in parseVoiceCommand below, not entries here.
  */
export const HINDI_COMMANDS: Record<string, Intent> = {
  // Save / run / stop / close
  सहेजो: { type: 'save' },
  'सेव करो': { type: 'save' },
  'फ़ाइल सहेजो': { type: 'save' },
  'फाइल सहेजो': { type: 'save' },
  चलाओ: { type: 'run' },
  'रन करो': { type: 'run' },
  'इसे चलाओ': { type: 'run' },
  'टेस्ट चलाओ': { type: 'runTests' },
  'टेस्ट करो': { type: 'runTests' },
  'बिल्ड करो': { type: 'build' },
  रुको: { type: 'stopListening' },
  'रुक जाओ': { type: 'stopListening' },
  'सुनना बंद करो': { type: 'stopListening' },
  'सुनना रोक दो': { type: 'stopListening' },
  'बंद करो': { type: 'closeEditor' },
  'फ़ाइल बंद करो': { type: 'closeEditor' },
  'फाइल बंद करो': { type: 'closeEditor' },
  // Reading
  'लाइन पढ़ो': { type: 'readLine' },
  'यह लाइन पढ़ो': { type: 'readLine' },
  'इस लाइन को पढ़ो': { type: 'readLine' },
  'चयन पढ़ो': { type: 'readSelection' },
  'चुने हुए को पढ़ो': { type: 'readSelection' },
  'फ़ाइल पढ़ो': { type: 'readFile' },
  'फाइल पढ़ो': { type: 'readFile' },
  'पूरी फ़ाइल पढ़ो': { type: 'readFile' },
  'पूरी फाइल पढ़ो': { type: 'readFile' },
  'आगे पढ़ो': { type: 'continueReading' },
  'पढ़ते रहो': { type: 'continueReading' },
  // Errors
  'गलतियाँ पढ़ो': { type: 'readProblems' },
  'गलतियां पढ़ो': { type: 'readProblems' },
  'एरर पढ़ो': { type: 'readProblems' },
  'समस्याएँ पढ़ो': { type: 'readProblems' },
  'क्या गलत है': { type: 'readProblems' },
  'अगली गलती': { type: 'nextError' },
  'अगली समस्या': { type: 'nextError' },
  'अगला एरर': { type: 'nextError' },
  'पिछली गलती': { type: 'prevError' },
  'पिछली समस्या': { type: 'prevError' },
  'पिछला एरर': { type: 'prevError' },
  // Terminal
  'टर्मिनल पढ़ो': { type: 'readTerminal' },
  'टर्मिनल खोलो': { type: 'showTerminal' },
  // Display / accessibility
  'हाई कंट्रास्ट चालू करो': { type: 'highContrastOn' },
  'हाई कंट्रास्ट बंद करो': { type: 'highContrastOff' },
  'टेक्स्ट बड़ा करो': { type: 'fontSizeBigger' },
  'टेक्स्ट छोटा करो': { type: 'fontSizeSmaller' },
  'वर्ड रैप चालू करो': { type: 'wordWrapOn' },
  'वर्ड रैप बंद करो': { type: 'wordWrapOff' },
  'स्क्रीन रीडर चालू करो': { type: 'screenReaderOn' },
  'स्क्रीन रीडर बंद करो': { type: 'screenReaderOff' },
  'ब्रेल के लिए पढ़ो': { type: 'readForBraille' },
};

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

/** Devanagari digits (०-९) -> ASCII digits, for "लाइन ४२ पर जाओ". */
const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

/**
  * Hindi number words -> values. Covers 1-19, the tens, and every
  * compound 21-99 (e.g. बयालीस = 42, इक्यावन = 51, निन्यानवे = 99),
  * plus common spelling variants (पांच/पाँच, छह/छः). Compounds are
  * single words with their full value, so the same accumulation loop
  * as English works: "एक सौ तेईस" is 1, then सौ multiplies to 100,
  * then तेईस adds 23.
  */
const HINDI_NUMBERS: Record<string, number> = {
  एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, छः: 6,
  सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13,
  चौदह: 14, पंद्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19,
  बीस: 20, इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25,
  छब्बीस: 26, सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29, तीस: 30,
  इकतीस: 31, बत्तीस: 32, तैंतीस: 33, चौंतीस: 34, पैंतीस: 35,
  छत्तीस: 36, सैंतीस: 37, अड़तीस: 38, उनतालीस: 39, चालीस: 40,
  इकतालीस: 41, बयालीस: 42, तैंतालीस: 43, चौवालीस: 44, पैंतालीस: 45,
  छियालीस: 46, सैंतालीस: 47, अड़तालीस: 48, उनचास: 49, पचास: 50,
  इक्यावन: 51, बावन: 52, तिरेपन: 53, चौवन: 54, पचपन: 55,
  छप्पन: 56, सत्तावन: 57, अट्ठावन: 58, उनसठ: 59, साठ: 60,
  इकसठ: 61, बासठ: 62, तिरेसठ: 63, चौंसठ: 64, पैंसठ: 65,
  छियासठ: 66, सड़सठ: 67, अड़सठ: 68, उनहत्तर: 69, सत्तर: 70,
  इकहत्तर: 71, बहत्तर: 72, तिहत्तर: 73, चौहत्तर: 74, पचहत्तर: 75,
  छिहत्तर: 76, सतहत्तर: 77, अठहत्तर: 78, उनासी: 79, अस्सी: 80,
  इक्यासी: 81, बयासी: 82, तिरासी: 83, चौरासी: 84, पचासी: 85,
  छियासी: 86, सत्तासी: 87, अट्ठासी: 88, नवासी: 89, नब्बे: 90,
  इक्यानवे: 91, बानवे: 92, तिरानवे: 93, चौरानवे: 94, पचानवे: 95,
  छियानवे: 96, सत्तानवे: 97, अट्ठानवे: 98, निन्यानवे: 99,
};

/**
  * Parse a number written as digits ("42", "४२") or words ("forty two",
  * "one hundred and twenty three", "two thousand and five", "बयालीस",
  * "एक सौ तेईस"). Returns undefined when the text is not a number.
  */
export function parseNumber(text: string): number | undefined {
  const trimmed = text
    .trim()
    .toLowerCase()
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d]);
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
    } else if (word === 'hundred' || word === 'सौ') {
      current = (current || 1) * 100;
      seen = true;
    } else if (word === 'thousand' || word === 'हजार' || word === 'हज़ार') {
      result += (current || 1) * 1000;
      current = 0;
      seen = true;
    } else if (word in HINDI_NUMBERS) {
      current += HINDI_NUMBERS[word];
      seen = true;
    } else {
      return undefined;
    }
  }
  return seen ? result + current : undefined;
}

/**
  * Render one side of a spoken breakpoint condition as a debug-adapter
  * expression: number words become digits ("ten" -> 10), quoted strings
  * stay quoted, anything else is kept verbatim as an identifier.
  */
function renderConditionValue(raw: string): string {
  const value = raw.trim().replace(/[.,]+$/, '');
  if (!value) {
    return value;
  }
  if (/^["'].+["']$/.test(value)) {
    return value;
  }
  const num = parseNumber(value);
  return num !== undefined ? String(num) : value;
}

/**
  * Parse a spoken breakpoint condition ("count is over 10", "x equals y",
  * "done") into a debug-adapter expression ("count > 10", "x === y",
  * "done"). Returns undefined only for an empty condition.
  *
  * Deliberately small: one comparison between a name and a value, or a
  * bare truthy expression. Anything it cannot recognise is returned
  * verbatim, so the debug adapter — not the parser — is the judge of
  * whether the expression is valid, and the spoken confirmation always
  * says exactly what condition was set.
  */
export function parseCondition(text: string): string | undefined {
  const condition = text.trim().toLowerCase();
  if (!condition) {
    return undefined;
  }
  const patterns: [RegExp, string][] = [
    [/(.+?)\s+is\s+greater than or equal to\s+(.+)/, '>='],
    [/(.+?)\s+is\s+at least\s+(.+)/, '>='],
    [/(.+?)\s+is\s+less than or equal to\s+(.+)/, '<='],
    [/(.+?)\s+is\s+at most\s+(.+)/, '<='],
    [/(.+?)\s+is\s+greater than\s+(.+)/, '>'],
    [/(.+?)\s+is\s+more than\s+(.+)/, '>'],
    [/(.+?)\s+is\s+over\s+(.+)/, '>'],
    [/(.+?)\s+is\s+above\s+(.+)/, '>'],
    [/(.+?)\s+is\s+less than\s+(.+)/, '<'],
    [/(.+?)\s+is\s+under\s+(.+)/, '<'],
    [/(.+?)\s+is\s+below\s+(.+)/, '<'],
    [/(.+?)\s+is\s+not equal to\s+(.+)/, '!=='],
    [/(.+?)\s+does not equal\s+(.+)/, '!=='],
    [/(.+?)\s+is not\s+(.+)/, '!=='],
    [/(.+?)\s+is\s+equal to\s+(.+)/, '==='],
    [/(.+?)\s+equals\s+(.+)/, '==='],
    [/(.+?)\s+is\s+(.+)/, '==='],
  ];
  for (const [pattern, operator] of patterns) {
    const match = condition.match(pattern);
    if (match) {
      const left = match[1].trim();
      const right = renderConditionValue(match[2]);
      if (left && right) {
        return `${left} ${operator} ${right}`;
      }
    }
  }
  // A bare expression ("break when done") is a truthy condition as-is.
  return condition;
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

/**
  * Does this (normalized) transcript look like a natural-language code
  * request? These patterns mirror the generators in codegen.ts. They are
  * deliberately anchored on code verbs ("make a function", "log",
  * "return") so ordinary dictation and the other command families never
  * match — e.g. "type const x equals 5" stays dictation, and "go to
  * class user" stays a symbol jump.
  */
export function isCodeGenRequest(text: string): boolean {
  return (
    /^(?:make|create|add|write|define)?\s*(?:a\s+)?function\s+(?:called\s+|named\s+)?.+/.test(
      text,
    ) ||
    /^(?:create|make|add|declare|define|set)\b.*\b(?:variable|constant)\b/.test(
      text,
    ) ||
    /^set\s+[a-z][a-z0-9 ]*\s+to\s+.+/.test(text) ||
    /^(?:create|make|add|define)?\s*(?:a\s+)?class\s+(?:called\s+|named\s+)?.+/.test(
      text,
    ) ||
    /^(?:add|create|make)?\s*(?:an?\s+)?if\s+statement\b/.test(text) ||
    /^(?:add|create|make)?\s*if\s+.+/.test(text) ||
    /^(?:add|create|make)?\s*(?:a\s+)?(?:for\s+loop|loop)\s+(?:over|through|from)\b/.test(
      text,
    ) ||
    /^(?:add|create|make)?\s*(?:a\s+)?for\s+each\s+\w+\s+in\s+.+/.test(text) ||
    /^(?:add|create|make)?\s*(?:a\s+)?while\s+(?:loop\s+)?.+/.test(text) ||
    /^(?:add\s+)?(?:a\s+)?console\s+log\b/.test(text) ||
    /^(?:add\s+)?(?:a\s+)?(?:log|print)\s+.+/.test(text) ||
    /^(?:add\s+)?(?:a\s+)?comment\s+.+/.test(text) ||
    /^return\s+.+/.test(text)
  );
}

/** Parse one (already transcribed) voice command into an Intent.
  * `macros` are the user's taught phrases; a transcript that matches one
  * runs it — but only after every built-in intent has had its chance, so
  * a taught phrase can never shadow a built-in command. */
export function parseVoiceCommand(input: string, macros: MacroLike[] = []): Intent {
  const raw = input.trim();
  const text = normalizeTranscript(raw);
  if (!text) {
    return { type: 'unknown', raw };
  }

  // --- Understand: outline, explain, usages, errors ----------------------
  // These sit before "go to symbol" / "read problems" below: "what's in
  // this file" and "where is this used" must not fall through to the
  // generic symbol or problem handlers.
  if (text === 'explain with muse') {
    return { type: 'explainWithMuse' };
  }
  if (text === 'ask muse about this error') {
    return { type: 'askMuseAboutError' };
  }
  if (
    text === "what's in this file" ||
    text === 'what is in this file' ||
    text === 'what is in this file?' ||
    text === "what's in this file?" ||
    text === 'list functions' ||
    text === 'list all functions' ||
    text === 'list symbols' ||
    text === 'show symbols' ||
    text === 'file outline' ||
    text === 'show outline' ||
    text === 'outline' ||
    text === 'what functions are in this file' ||
    text === 'what is in this file'
  ) {
    return { type: 'fileOutline' };
  }
  if (
    text === 'explain this function' ||
    text === 'explain function' ||
    text === 'explain the function' ||
    text === 'explain this' ||
    text === 'what does this function do' ||
    text === 'what does this do' ||
    text === 'explain the function i am in' ||
    text === "explain what this function does"
  ) {
    return { type: 'explainFunction' };
  }
  if (
    text === 'where is this used' ||
    text === 'where is this used?' ||
    text === 'find usages' ||
    text === 'find usages of this' ||
    text === 'show usages' ||
    text === 'show usages of this' ||
    text === 'who uses this' ||
    text === 'who calls this'
  ) {
    return { type: 'findUsages' };
  }
  const usagesMatch = text.match(
    /^(?:where is|find usages of|show usages of|who uses|who calls)\s+(.+?)(?:\s+used)?$/,
  );
  if (usagesMatch) {
    const name = usagesMatch[1]
      .replace(/^["']|["']$/g, '')
      .replace(/\s+used$/, '')
      .trim();
    if (name) {
      return { type: 'findUsages', name };
    }
  }
  if (
    text === 'what does this error mean' ||
    text === 'what does that error mean' ||
    text === 'what does this error mean?' ||
    text === 'what does that error mean?' ||
    text === 'explain this error' ||
    text === 'explain the error' ||
    text === 'what does it mean' ||
    text === 'what does the error mean' ||
    text === 'explain the current error'
  ) {
    return { type: 'explainError' };
  }
  // --- Hindi commands ------------------------------------------------------
  // Exact-phrase table first (see HINDI_COMMANDS above). Devanagari
  // cannot collide with the English patterns below, so this runs first
  // for clarity, not for disambiguation.
  if (text in HINDI_COMMANDS) {
    return HINDI_COMMANDS[text];
  }
  // Parameterized Hindi: "फ़ाइल खोलो auth" / "खोलो auth" (open by name).
  const hindiOpenMatch =
    text.match(/^(?:फ़ाइल|फाइल|फ़ाईल)\s+(?:खोलो|खोल)\s+(.+)$/) ||
    text.match(/^खोलो\s+(.+)$/);
  if (hindiOpenMatch) {
    const name = hindiOpenMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'openFile', name };
    }
  }
  // Parameterized Hindi: "लाइन ४२ पर जाओ" / "लाइन बयालीस पर जाओ" /
  // "जाओ लाइन ४२ पर" (go to a line). parseNumber handles Devanagari
  // digits and Hindi number words.
  const hindiLineMatch =
    text.match(/^(?:लाइन|पंक्ति)\s+(.+)$/) ||
    text.match(/^(?:जाओ|जाइए)\s+(?:लाइन|पंक्ति)\s+(.+)$/);
  if (hindiLineMatch) {
    const numberText = hindiLineMatch[1]
      .replace(/\s*(?:पर\s+जाओ|पर\s+जाइए|पर\s+जाना|जाओ|जाइए|पर)$/, '')
      .trim();
    const line = parseNumber(numberText);
    if (line !== undefined) {
      return { type: 'goToLine', line };
    }
  }

  // --- Debugging ---------------------------------------------------------
  // "stop debugging" must be checked before the generic "stop" handling
  // below would swallow it — it does not, but keep the family together.
  if (
    text === 'stop debugging' ||
    text === 'stop debug' ||
    text === 'stop the debugger'
  ) {
    return { type: 'stopDebugging' };
  }
  if (
    text === 'start debugging' ||
    text === 'start debug' ||
    text === 'debug' ||
    text === 'debug this' ||
    text === 'debug this file' ||
    text === 'run and debug'
  ) {
    return { type: 'startDebugging' };
  }
  if (
    /^(?:set|add)(?: a)? breakpoint(?: (?:on|at) this line| here| on this line)?$/.test(
      text,
    ) ||
    text === 'breakpoint here'
  ) {
    return { type: 'setBreakpoint' };
  }
  if (
    /^(?:remove|clear|delete)(?: a)? breakpoint(?: here| on this line)?$/.test(
      text,
    )
  ) {
    return { type: 'removeBreakpoint' };
  }
  if (
    text === 'list breakpoints' ||
    text === 'list all breakpoints' ||
    text === 'show breakpoints' ||
    text === 'show all breakpoints' ||
    text === 'what breakpoints' ||
    text === 'what breakpoints are set'
  ) {
    return { type: 'listBreakpoints' };
  }
  // Conditional breakpoints — checked before the plain "set breakpoint"
  // patterns so "when …" is not swallowed by them.
  const conditionalMatch =
    text.match(/^(?:set a )?breakpoint (?:here )?when (.+)$/) ??
    text.match(/^set a conditional breakpoint when (.+)$/) ??
    text.match(/^(?:break|stop)(?: here)? (?:only )?when (.+)$/);
  if (conditionalMatch) {
    const condition = parseCondition(conditionalMatch[1]);
    if (condition) {
      return { type: 'setConditionalBreakpoint', condition };
    }
  }
  if (
    text === 'list conditional breakpoints' ||
    text === 'list all conditional breakpoints' ||
    text === 'show conditional breakpoints' ||
    text === 'show all conditional breakpoints' ||
    text === 'what conditional breakpoints' ||
    text === 'what conditional breakpoints are set'
  ) {
    return { type: 'listConditionalBreakpoints' };
  }
  if (
    text === 'remove condition' ||
    text === 'remove the condition' ||
    text === 'remove breakpoint condition' ||
    text === 'remove the breakpoint condition' ||
    text === 'clear condition' ||
    text === 'clear the condition'
  ) {
    return { type: 'removeBreakpointCondition' };
  }
  if (text === 'step over' || text === 'step over line') {
    return { type: 'debugStep', step: 'over' };
  }
  if (text === 'step into' || text === 'step into function') {
    return { type: 'debugStep', step: 'into' };
  }
  if (text === 'step out' || text === 'step out of function') {
    return { type: 'debugStep', step: 'out' };
  }
  if (
    text === 'continue' ||
    text === 'continue debugging' ||
    text === 'resume' ||
    text === 'resume debugging' ||
    text === 'continue execution'
  ) {
    return { type: 'debugContinue' };
  }
  const valueMatch = text.match(
    /^(?:what is|what's|show)(?: the)? value of (.+)$/,
  );
  if (valueMatch) {
    const name = valueMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'debugValue', name };
    }
  }
  const evalMatch = text.match(/^(?:evaluate|inspect)\s+(.+)$/);
  if (evalMatch) {
    const name = evalMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'debugValue', name };
    }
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
  // "translate to hindi" / "start translating to spanish": the S2S session
  // uses this pair (source = STT language, target = requested). An
  // unrecognised language still starts translation with the configured
  // default target instead of failing the command.
  const translateToMatch = text.match(
    /^(?:start translating to|translate to|translate this to|start translation to)\s+(.+)$/,
  );
  if (translateToMatch) {
    const targetLanguage = resolveLanguageName(translateToMatch[1]);
    return targetLanguage
      ? { type: 'startTranslation', targetLanguage }
      : { type: 'startTranslation' };
  }

  // --- Voice clone setup -------------------------------------------------
  if (
    text === 'clone my voice' ||
    text === 'clone voice' ||
    text === 'set up my voice' ||
    text === 'setup my voice' ||
    text === 'use my voice'
  ) {
    return { type: 'cloneVoice' };
  }

  // --- Editing: rename / extract / find / replace / select -------------
  // Placed before the codegen check: "rename this to x" and "select the
  // next 5 lines" never match a code pattern, but keeping the family
  // together makes the ordering explicit. Snippets live just before the
  // dictate branch below, because "insert …" would otherwise be
  // dictated verbatim.
  const renameMatch = text.match(
    /^rename\s+(?:this|it|the\s+symbol|symbol)?\s*to\s+(.+)$/,
  );
  if (renameMatch) {
    const newName = renameMatch[1].replace(/^["']|["']$/g, '').trim();
    if (newName) {
      return { type: 'renameSymbol', newName };
    }
  }
  // "rename login to signin": the handler checks the cursor is really
  // on the old name before renaming anything.
  const renameOldMatch = text.match(/^rename\s+(.+?)\s+to\s+(.+)$/);
  if (renameOldMatch) {
    const newName = renameOldMatch[2].replace(/^["']|["']$/g, '').trim();
    const expectedOldName = renameOldMatch[1].trim();
    if (newName && expectedOldName) {
      return { type: 'renameSymbol', newName, expectedOldName };
    }
  }
  const extractMatch = text.match(
    /^extract(?:\s+(?:this|the\s+selection|selection))?(?:\s+into(?:\s+a)?)?\s+function(?:\s+called\s+(.+))?$/,
  );
  if (extractMatch) {
    const name = extractMatch[1]?.replace(/^["']|["']$/g, '').trim();
    return name
      ? { type: 'extractFunction', name }
      : { type: 'extractFunction' };
  }
  if (
    text === 'confirm replace' ||
    text === 'confirm the replace' ||
    text === 'yes replace' ||
    text === 'do the replace'
  ) {
    return { type: 'confirmReplace' };
  }
  if (
    text === 'cancel replace' ||
    text === 'cancel the replace' ||
    text === "don't replace" ||
    text === 'do not replace'
  ) {
    return { type: 'cancelReplace' };
  }
  const findMatch = text.match(
    /^find\s+all\s+(.+?)(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:this\s+)?file)?$/,
  );
  if (findMatch) {
    const query = findMatch[1].trim();
    if (query) {
      const scope = /\bin\s+(?:this\s+)?file$/.test(text)
        ? 'file'
        : 'workspace';
      return { type: 'findAll', text: query, scope };
    }
  }
  const replaceMatch = text.match(
    /^replace\s+(.+?)\s+with\s+(.+?)(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:this\s+)?file)?$/,
  );
  if (replaceMatch) {
    const from = replaceMatch[1].trim();
    const to = replaceMatch[2].replace(/^["']|["']$/g, '').trim();
    if (from && to) {
      const scope = /\bin\s+(?:the\s+)?workspace$/.test(text)
        ? 'workspace'
        : 'file';
      return { type: 'replace', from, to, scope };
    }
  }
  const selectLinesMatch = text.match(
    /^select\s+(?:the\s+)?(next|previous|prev)\s+(.+?)\s+lines?$/,
  );
  if (selectLinesMatch) {
    const count = parseNumber(selectLinesMatch[2]);
    if (count !== undefined) {
      return {
        type: 'selectLines',
        direction: selectLinesMatch[1] === 'next' ? 'next' : 'previous',
        count,
      };
    }
  }
  const selectLineMatch = text.match(
    /^select\s+(?:the\s+)?(next|previous|prev)\s+line$/,
  );
  if (selectLineMatch) {
    return {
      type: 'selectLines',
      direction: selectLineMatch[1] === 'next' ? 'next' : 'previous',
      count: 1,
    };
  }
  const selectOccurrencesMatch = text.match(
    /^select\s+all\s+occurrences\s+of\s+(.+)$/,
  );
  if (selectOccurrencesMatch) {
    const query = selectOccurrencesMatch[1].trim();
    if (query) {
      return { type: 'selectOccurrences', text: query };
    }
  }
  // --- User-defined voice commands (macros) ------------------------------
  // "teach me a command" starts the guided teach flow; "when I say X,
  // do Y" teaches in one utterance. Listing and forgetting are built-ins
  // too, so a taught phrase can never shadow them (see findMacroCollision).
  if (
    text === 'teach me a command' ||
    text === 'teach me' ||
    text === 'teach a command' ||
    text === 'teach a new command' ||
    text === 'teach me a new command'
  ) {
    return { type: 'teachCommand' };
  }
  const teachMacroMatch = text.match(
    /^(?:teach(?: me)?(?: a(?: new)? command)?[,:]?\s+)?when i say (.+?) do (.+)$/,
  );
  if (teachMacroMatch) {
    const phrase = teachMacroMatch[1].replace(/,$/, '').trim();
    const actionsText = teachMacroMatch[2].trim();
    if (phrase && actionsText) {
      return { type: 'teachMacro', phrase, actionsText };
    }
  }
  if (
    text === 'what are my commands' ||
    text === 'list my commands' ||
    text === 'show my commands' ||
    text === 'what commands do i have' ||
    text === 'what commands have i taught you' ||
    text === 'list my custom commands'
  ) {
    return { type: 'listMacros' };
  }
  const forgetMatch = text.match(
    /^(?:forget|delete|remove)(?: my)? command (.+)$/,
  );
  if (forgetMatch) {
    const phrase = forgetMatch[1].trim();
    if (phrase) {
      return { type: 'forgetMacro', phrase };
    }
  }

  // --- Code generation ("make a function …", "log …", …) ------------------
  // Must run BEFORE the generic dictate branch below, or "dictate …"
  // is not the only risk: a bare code phrase has no dictate prefix, but
  // keeping this first makes the ordering explicit and protects the
  // "type …" / "insert …" dictate forms, which never match these
  // patterns. When codegen.ts cannot turn the request into code, the
  // handler falls back to dictating the request verbatim.
  if (isCodeGenRequest(text)) {
    return { type: 'generateCode', request: text };
  }

  // --- Snippets ("insert a for loop", "insert a react component …") ---
  // Must run before the dictate branch: "insert …" would otherwise be
  // dictated verbatim. A bare "insert a for loop" is a template; a loop
  // over a collection ("insert a for loop over users") is not a snippet
  // and falls through to dictation.
  const snippetMatch = text.match(
    /^(?:insert|add)\s+(?:a\s+)?(for\s+loop|react\s+component|function|class)(?:\s+called\s+(.+))?$/,
  );
  if (snippetMatch) {
    const kindText = snippetMatch[1];
    const name = snippetMatch[2]?.replace(/^["']|["']$/g, '').trim();
    const kind =
      kindText === 'for loop'
        ? 'forLoop'
        : kindText === 'react component'
          ? 'reactComponent'
          : kindText === 'function'
            ? 'function'
            : 'class';
    // "insert a for loop called x" makes no sense; only functions,
    // classes and components take a name.
    if (kind === 'forLoop' && name) {
      // Fall through to dictation rather than guessing.
    } else {
      return name
        ? { type: 'insertSnippet', kind, name }
        : { type: 'insertSnippet', kind };
    }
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

  // --- Display / accessibility -------------------------------------------
  if (
    text === 'turn on high contrast' ||
    text === 'enable high contrast' ||
    text === 'high contrast on' ||
    text === 'turn high contrast on'
  ) {
    return { type: 'highContrastOn' };
  }
  if (
    text === 'turn off high contrast' ||
    text === 'disable high contrast' ||
    text === 'high contrast off' ||
    text === 'turn high contrast off'
  ) {
    return { type: 'highContrastOff' };
  }
  if (
    text === 'make the text bigger' ||
    text === 'make text bigger' ||
    text === 'increase font size' ||
    text === 'increase text size' ||
    text === 'bigger text'
  ) {
    return { type: 'fontSizeBigger' };
  }
  if (
    text === 'make the text smaller' ||
    text === 'make text smaller' ||
    text === 'decrease font size' ||
    text === 'decrease text size' ||
    text === 'smaller text'
  ) {
    return { type: 'fontSizeSmaller' };
  }
  if (
    text === 'turn on word wrap' ||
    text === 'enable word wrap' ||
    text === 'word wrap on'
  ) {
    return { type: 'wordWrapOn' };
  }
  if (
    text === 'turn off word wrap' ||
    text === 'disable word wrap' ||
    text === 'word wrap off'
  ) {
    return { type: 'wordWrapOff' };
  }
  if (
    text === 'turn on screen reader mode' ||
    text === 'enable screen reader mode' ||
    text === 'screen reader mode on'
  ) {
    return { type: 'screenReaderOn' };
  }
  if (
    text === 'turn off screen reader mode' ||
    text === 'disable screen reader mode' ||
    text === 'screen reader mode off'
  ) {
    return { type: 'screenReaderOff' };
  }
  if (
    text === 'read for braille' ||
    text === 'read this for braille' ||
    text === 'make a braille copy' ||
    text === 'braille copy'
  ) {
    return { type: 'readForBraille' };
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
    text === 'continue reading' ||
    text === 'keep reading' ||
    text === 'read more' ||
    text === 'read on' ||
    text === 'continue' ||
    text === 'more'
  ) {
    return { type: 'continueReading' };
  }
  if (
    text === 'read terminal' ||
    text === 'read the terminal' ||
    text === 'read terminal output' ||
    text === 'read the terminal output' ||
    text === 'what did it print' ||
    text === 'what did the terminal say' ||
    text === 'what did it say' ||
    text === 'what happened in the terminal' ||
    text === 'terminal output'
  ) {
    return { type: 'readTerminal' };
  }
  if (
    text === 'read it all' ||
    text === 'read all terminal output' ||
    text === 'read the whole terminal' ||
    text === 'read the whole terminal output' ||
    text === 'read entire terminal output'
  ) {
    return { type: 'readTerminalAll' };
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
    text === 'which tests failed' ||
    text === 'which tests failed and why' ||
    text === 'what tests failed' ||
    text === 'which tests passed' ||
    text === 'what tests passed' ||
    text === 'read test results' ||
    text === 'read the test results' ||
    text === 'test results' ||
    text === 'show test results' ||
    text === 'how did the tests go'
  ) {
    return { type: 'readTestResults' };
  }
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

  // --- Git ---------------------------------------------------------------
  if (
    text === 'git status' ||
    text === 'what changed' ||
    text === 'what has changed' ||
    text === 'show changes' ||
    text === 'show git status' ||
    text === 'what has changed in git'
  ) {
    return { type: 'gitStatus' };
  }
  if (
    text === 'what branch am i on' ||
    text === 'which branch am i on' ||
    text === 'what branch' ||
    text === 'which branch' ||
    text === 'current branch' ||
    text === 'show branch' ||
    text === 'show current branch' ||
    text === 'what is the current branch'
  ) {
    return { type: 'gitBranch' };
  }
  if (
    text === 'push' ||
    text === 'push changes' ||
    text === 'git push' ||
    text === 'push to remote'
  ) {
    return { type: 'gitPush' };
  }
  const commitMatch = text.match(
    /^commit(?: this)?(?: with message| message| with)? (.+)$/,
  );
  if (commitMatch) {
    const message = commitMatch[1].replace(/^["']|["']$/g, '').trim();
    if (message) {
      return { type: 'gitCommit', message };
    }
  }
  const checkoutMatch = text.match(
    /^(?:switch to|switch|checkout)(?: branch)? (.+)$/,
  );
  if (checkoutMatch) {
    const branch = checkoutMatch[1]
      .replace(/^["']|["']$/g, '')
      .replace(/\s+branch$/, '')
      .trim();
    if (branch) {
      return { type: 'gitCheckout', branch };
    }
  }

  // --- Diff review -------------------------------------------------------
  // "what changed" stays gitStatus (a file list); these are the hunk-by-
  // hunk review walkthrough.
  if (
    text === 'review changes' ||
    text === 'review the changes' ||
    text === 'review my changes' ||
    text === 'review diff' ||
    text === 'review the diff' ||
    text === 'show diff' ||
    text === 'show the diff' ||
    text === 'read diff' ||
    text === 'read the diff'
  ) {
    return { type: 'reviewDiff' };
  }
  if (
    text === 'next change' ||
    text === 'next hunk' ||
    text === 'next diff' ||
    text === 'next diff hunk' ||
    text === 'show next change'
  ) {
    return { type: 'nextDiffHunk' };
  }
  if (
    text === 'previous change' ||
    text === 'prev change' ||
    text === 'previous hunk' ||
    text === 'prev hunk' ||
    text === 'previous diff' ||
    text === 'prev diff' ||
    text === 'show previous change'
  ) {
    return { type: 'prevDiffHunk' };
  }
  if (
    text === 'approve this change' ||
    text === 'approve change' ||
    text === 'approve this' ||
    text === 'keep this change' ||
    text === 'keep change' ||
    text === 'approve'
  ) {
    return { type: 'approveDiffHunk' };
  }
  if (
    text === 'undo this change' ||
    text === 'undo change' ||
    text === 'undo this' ||
    text === 'revert this change' ||
    text === 'revert change' ||
    text === 'revert this'
  ) {
    return { type: 'undoDiffHunk' };
  }
  // --- Taught phrases (macros) -------------------------------------------
  // Last on purpose: built-ins always win, so a taught phrase can never
  // shadow one. Only an exact normalized match runs a macro.
  const macro = macros.find(
    (m) => normalizeTranscript(m.phrase) === text,
  );
  if (macro) {
    return { type: 'runMacro', phrase: macro.phrase };
  }

  return { type: 'unknown', raw };
}
