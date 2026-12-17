/**
 * ASR-error-aware intent repair — pure TypeScript, no VS Code
 * dependency.
 *
 * Speech recognition mishears blind and low-vision users all
 * the time: "read this file" comes back as "reed this fail",
 * Hinglish "file khol do" and Devanagari "फ़ाइल खोल दो" get
 * mangled in their own ways, and today a garbled command just
 * fails with no hint of what was nearly understood. This
 * module takes a possibly-garbled transcript, normalizes it
 * (case, punctuation, common ASR confusions, Hindi
 * transliteration and Devanagari variants), and fuzzy-matches
 * it against a curated catalogue of canonical Blind Coders
 * voice phrases, returning ranked candidates with confidence
 * scores.
 *
 * SAFETY, the whole point of the design: repair NEVER
 * executes the repaired command. It only speaks what it
 * thinks the user meant. One clear winner is read back for
 * the user to say themselves; two close candidates become a
 * spoken clarification question; nothing close is an honest
 * "I could not repair that". When the top candidate is
 * destructive (delete, commit, push, run, kill, …) the spoken
 * answer warns explicitly and requires the user to say the
 * full command themselves. There is no execution path in
 * this module at all — it returns strings and scores only.
 */

export type IntentRepairLanguage = 'en' | 'hi';

export interface RepairCatalogueEntry {
  /** Canonical voice phrase, as the parser understands it. */
  phrase: string;
  /** Plain-language description of what the phrase does. */
  description: string;
  category:
    | 'reading'
    | 'errors'
    | 'editing'
    | 'git'
    | 'terminal'
    | 'help'
    | 'navigation';
  /** True when running it changes or destroys something. */
  destructive: boolean;
  /**
   * True when the phrase is a template the user completes
   * with an argument (a file name, a commit message, …), so
   * the bare phrase alone is not a complete command.
   */
  template?: boolean;
}

/**
 * The curated catalogue: core phrases across reading, editing,
 * git, terminal, errors, help and navigation. Every phrase is
 * one the real parser understands (the unit test runs each
 * through parseVoiceCommand), so a repair suggestion is never
 * a dead phrase. Destructive entries are flagged so the
 * spoken answer can warn instead of merely suggesting.
 */
export const REPAIR_CATALOGUE: RepairCatalogueEntry[] = [
  // Reading
  { phrase: 'where am i', description: 'say where the cursor is', category: 'reading', destructive: false },
  { phrase: 'read this line', description: 'read the current line aloud', category: 'reading', destructive: false },
  { phrase: 'read this paragraph', description: 'read the current paragraph aloud', category: 'reading', destructive: false },
  { phrase: 'read file', description: 'read the whole open file aloud', category: 'reading', destructive: false },
  { phrase: 'read selection', description: 'read the selected text aloud', category: 'reading', destructive: false },
  { phrase: 'read the terminal', description: 'read the terminal output aloud', category: 'reading', destructive: false },
  { phrase: 'spell this word', description: 'spell the current word letter by letter', category: 'reading', destructive: false },
  { phrase: 'what is selected', description: 'say what text is selected', category: 'reading', destructive: false },
  { phrase: 'explain this file', description: 'explain what the open file does', category: 'reading', destructive: false },
  { phrase: 'explain this function', description: 'explain what the current function does', category: 'reading', destructive: false },
  // Errors
  { phrase: 'list errors', description: 'list the errors in this file', category: 'errors', destructive: false },
  { phrase: 'read errors', description: 'read the current errors aloud', category: 'errors', destructive: false },
  { phrase: 'next error', description: 'move to the next error', category: 'errors', destructive: false },
  { phrase: 'previous error', description: 'move to the previous error', category: 'errors', destructive: false },
  { phrase: 'explain this error', description: 'explain the current error in plain words', category: 'errors', destructive: false },
  // Editing and files
  { phrase: 'save file', description: 'save the open file', category: 'editing', destructive: false },
  { phrase: 'undo', description: 'undo the last edit', category: 'editing', destructive: false },
  { phrase: 'redo', description: 'redo the edit you undid', category: 'editing', destructive: false },
  { phrase: 'delete this line', description: 'delete the current line', category: 'editing', destructive: true },
  { phrase: 'format this document', description: 'reformat the whole document', category: 'editing', destructive: true },
  { phrase: 'copy', description: 'copy the selection', category: 'editing', destructive: false },
  { phrase: 'paste', description: 'paste at the cursor', category: 'editing', destructive: true },
  { phrase: 'new file', description: 'create a new file', category: 'editing', destructive: false },
  { phrase: 'list files', description: 'list the files in the workspace', category: 'editing', destructive: false },
  { phrase: 'close tab', description: 'close the current tab', category: 'editing', destructive: false },
  { phrase: 'close file', description: 'close the open file', category: 'editing', destructive: true },
  { phrase: 'open file', description: 'open a file, saying its name after it', category: 'editing', destructive: false, template: true },
  { phrase: 'replace in file', description: 'replace a word throughout the file, saying the old and new words', category: 'editing', destructive: true, template: true },
  // Git
  { phrase: 'git status', description: 'say what has changed in git', category: 'git', destructive: false },
  { phrase: 'what changed', description: 'summarize your uncommitted changes', category: 'git', destructive: false },
  { phrase: 'list branches', description: 'list the git branches', category: 'git', destructive: false },
  { phrase: 'current branch', description: 'say which git branch you are on', category: 'git', destructive: false },
  { phrase: 'last commits', description: 'read the most recent commits', category: 'git', destructive: false },
  { phrase: 'commit with message', description: 'commit your changes, adding your message after it', category: 'git', destructive: true, template: true },
  { phrase: 'push changes', description: 'push your commits to the remote', category: 'git', destructive: true },
  { phrase: 'create a pull request', description: 'draft a pull request from your branch', category: 'git', destructive: true },
  // Terminal and running
  { phrase: 'open terminal', description: 'open or show the terminal', category: 'terminal', destructive: false },
  { phrase: 'list terminals', description: 'list the open terminals', category: 'terminal', destructive: false },
  { phrase: 'read last terminal output', description: 'read the last thing the terminal printed', category: 'terminal', destructive: false },
  { phrase: 'run tests', description: 'run the project tests', category: 'terminal', destructive: true },
  { phrase: 'run this file', description: 'run the open file', category: 'terminal', destructive: true },
  { phrase: 'kill terminal', description: 'kill the current terminal', category: 'terminal', destructive: true },
  { phrase: 'run command', description: 'run a shell command in the terminal, saying the command after it', category: 'terminal', destructive: true, template: true },
  { phrase: 'list tasks', description: 'list the tasks and scripts you can run', category: 'terminal', destructive: false },
  // Help and voice
  { phrase: 'help', description: 'hear the help topics', category: 'help', destructive: false },
  { phrase: 'what can you do', description: 'hear what Blind Coders can do', category: 'help', destructive: false },
  { phrase: 'help with git', description: 'hear the git voice phrases', category: 'help', destructive: false },
  { phrase: 'start tutorial', description: 'start the guided tutorial', category: 'help', destructive: false },
  { phrase: 'stop speaking', description: 'stop the current speech', category: 'help', destructive: false },
  { phrase: 'repeat that', description: 'repeat the last thing spoken', category: 'help', destructive: false },
  // Navigation
  { phrase: 'go to definition', description: 'jump to where this symbol is defined', category: 'navigation', destructive: false },
  { phrase: 'find references', description: 'find where this symbol is used', category: 'navigation', destructive: false },
  { phrase: 'what keys are here', description: 'list the keys in this JSON or YAML object', category: 'navigation', destructive: false },
  { phrase: 'read my settings', description: 'read your Blind Coders settings aloud', category: 'navigation', destructive: false },
];

/**
 * Token-level ASR confusions and Hindi variants, mapped to
 * the canonical token. Applied to BOTH the garbled input and
 * the catalogue phrases, so "reed this fail" and "read file"
 * meet in the middle. English homophones speech recognizers
 * actually produce (reed/read, fail/file, rite/write,
 * clothes/close, safe/save, lion/line, era/error, comet/
 * commit, bush/push), Hinglish verbs in their spelling
 * variants (kholo / khol do, batao / bata do, padho, band
 * karo), and Devanagari equivalents (खोलो, बताओ, पढ़ो, बंद).
 */
const TOKEN_MAP: Record<string, string> = {
  // English ASR confusions
  reed: 'read',
  reads: 'read',
  fail: 'file',
  phile: 'file',
  rite: 'write',
  right: 'write',
  clothes: 'close',
  cloths: 'close',
  safe: 'save',
  lion: 'line',
  lines: 'line',
  era: 'error',
  eras: 'error',
  errors: 'error',
  comet: 'commit',
  commits: 'commit',
  bush: 'push',
  brunch: 'branch',
  branches: 'branch',
  get: 'git',
  text: 'test',
  tests: 'test',
  turnimal: 'terminal',
  opin: 'open',
  opan: 'open',
  tabs: 'tab',
  dilate: 'delete',
  delet: 'delete',
  fourmat: 'format',
  explane: 'explain',
  curent: 'current',
  prev: 'previous',
  previos: 'previous',
  held: 'help',
  speeking: 'speaking',
  repeet: 'repeat',
  shwo: 'show',
  killl: 'kill',
  clos: 'close',
  pul: 'pull',
  pool: 'pull',
  functoin: 'function',
  comand: 'command',
  comands: 'command',
  selektion: 'selection',
  // Hinglish (roman Hindi) verbs and nouns
  kholo: 'open',
  khol: 'open',
  kholna: 'open',
  band: 'close',
  batao: 'read',
  bata: 'read',
  bataiye: 'read',
  padho: 'read',
  padh: 'read',
  sunao: 'read',
  likho: 'write',
  mitao: 'delete',
  hatao: 'delete',
  hata: 'delete',
  chalao: 'run',
  ruko: 'stop',
  samjhao: 'explain',
  dikhao: 'list',
  galti: 'error',
  galtiyan: 'error',
  // Devanagari equivalents
  'खोलो': 'open',
  'खोल': 'open',
  'बंद': 'close',
  'बताओ': 'read',
  'बता': 'read',
  'पढ़ो': 'read',
  'पढ़': 'read',
  'सुनाओ': 'read',
  'लिखो': 'write',
  'मिटाओ': 'delete',
  'हटाओ': 'delete',
  'चलाओ': 'run',
  'रुको': 'stop',
  'समझाओ': 'explain',
  'दिखाओ': 'list',
  'फ़ाइल': 'file',
  'फाइल': 'file',
  'लाइन': 'line',
  'एरर': 'error',
  'गलती': 'error',
  'टैब': 'tab',
  'टर्मिनल': 'terminal',
  'कमिट': 'commit',
  'पुश': 'push',
  'सेव': 'save',
  'मदद': 'help',
  'कोड': 'code',
  'फंक्शन': 'function',
  'ब्रांच': 'branch',
  'टेस्ट': 'test',
};

/** Filler words dropped on both sides before matching. */
const DROP_TOKENS = new Set([
  'the',
  'a',
  'an',
  'please',
  'plz',
  'karo',
  'do',
  'yaar',
  'hai',
  'ko',
  'ka',
  'ki',
  'ke',
  'mein',
  'me',
  'ye',
  'yeh',
  'is',
  'us',
  'ek',
  'aur',
  'करो',
  'दो',
  'यह',
  'ये',
  'इस',
  'को',
  'का',
  'की',
  'के',
  'में',
  'है',
  'एक',
  'और',
]);

/** Multi-word confusions fixed before tokenizing. */
const PHRASE_FIXES: Array<[RegExp, string]> = [
  [/\bfor mat\b/g, 'format'],
  [/\bon do\b/g, 'undo'],
  [/\band do\b/g, 'undo'],
  [/\bre do\b/g, 'redo'],
  [/\bkhol do\b/g, 'open'],
  [/\bbata do\b/g, 'read'],
  [/\bpadh do\b/g, 'read'],
  [/\bband karo\b/g, 'close'],
  [/खोल दो/g, 'open'],
  [/बता दो/g, 'read'],
  [/पढ़ दो/g, 'read'],
  [/बंद करो/g, 'close'],
];

/**
 * Normalize a possibly-garbled transcript for matching:
 * lowercase, punctuation stripped, phrase-level confusions
 * fixed, filler dropped, each remaining token mapped through
 * the ASR/Hindi confusion table.
 */
/**
 * A garbled command is a short utterance; canonical phrases
 * are under 40 chars. Anything far longer cannot match, and
 * scoring it is quadratic (edit distance per catalogue
 * token), so cap before any work: a 2 MB transcript took
 * ~13 s in decideRepair before this cap (audit36 fuzz).
 */
export const MAX_REPAIR_INPUT_CHARS = 400;

export function normalizeForRepair(input: string): string {
  let text = (input ?? '')
    .slice(0, MAX_REPAIR_INPUT_CHARS)
    .toLowerCase()
    .trim();
  text = text.replace(/[.!?,;:"'“”‘’()[\]{}]/g, ' ');
  for (const [pattern, replacement] of PHRASE_FIXES) {
    text = text.replace(pattern, replacement);
  }
  const tokens = text
    .split(/\s+/)
    .filter(Boolean)
    .filter((token) => !DROP_TOKENS.has(token))
    .map((token) => TOKEN_MAP[token] ?? token);
  return tokens.join(' ');
}

function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  let previous = Array.from({ length: cols }, (_, j) => j);
  for (let i = 1; i < rows; i++) {
    const current = [i];
    for (let j = 1; j < cols; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[cols - 1];
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) {
    return 1;
  }
  const longest = Math.max(a.length, b.length);
  if (longest === 0) {
    return 0;
  }
  return 1 - editDistance(a, b) / longest;
}

/**
 * Similarity between two normalized phrases, 0..1: half
 * recall-weighted token overlap (order-free, so Hinglish word
 * order like "file kholo" still matches "open file"), plus best-match
 * token spelling similarity (so a near-miss spelling the
 * confusion table does not know still scores).
 */
export function repairSimilarity(
  normalizedInput: string,
  normalizedPhrase: string,
): number {
  const inputTokens = normalizedInput.split(/\s+/).filter(Boolean);
  const phraseTokens = normalizedPhrase.split(/\s+/).filter(Boolean);
  if (inputTokens.length === 0 || phraseTokens.length === 0) {
    return 0;
  }
  if (normalizedInput === normalizedPhrase) {
    return 1;
  }
  const inputSet = new Set(inputTokens);
  const phraseSet = new Set(phraseTokens);
  let shared = 0;
  for (const token of phraseSet) {
    if (inputSet.has(token)) {
      shared++;
    }
  }
  // Recall-weighted F-measure: covering every word of the
  // canonical phrase matters more than extra garbled words,
  // so "reed this fail" (read this file) clearly beats
  // "read this line" even though the extra "this" matches it.
  const precision = shared / inputSet.size;
  const recall = shared / phraseSet.size;
  const fMeasure =
    precision + recall === 0
      ? 0
      : (5 * precision * recall) / (4 * precision + recall);
  let spellingTotal = 0;
  for (const phraseToken of phraseTokens) {
    let best = 0;
    for (const inputToken of inputTokens) {
      best = Math.max(best, tokenSimilarity(inputToken, phraseToken));
    }
    spellingTotal += best;
  }
  const spelling = spellingTotal / phraseTokens.length;
  return 0.7 * fMeasure + 0.3 * spelling;
}

export interface RepairCandidate {
  entry: RepairCatalogueEntry;
  /** Confidence, 0..1. */
  confidence: number;
}

export type RepairDecision =
  | { kind: 'clear'; candidate: RepairCandidate; ranked: RepairCandidate[] }
  | {
      kind: 'ambiguous';
      candidates: [RepairCandidate, RepairCandidate];
      ranked: RepairCandidate[];
    }
  | { kind: 'none'; suggestions: RepairCandidate[]; ranked: RepairCandidate[] };

/** A winner must reach this confidence to be read back. */
export const REPAIR_CLEAR_THRESHOLD = 0.62;
/** Two candidates this close are a clarification question. */
export const REPAIR_AMBIGUITY_MARGIN = 0.12;
/** Below this, a candidate is not even a suggestion. */
export const REPAIR_SUGGESTION_FLOOR = 0.3;

/** Rank the whole catalogue against a garbled transcript. */
export function rankRepairCandidates(
  garbled: string,
): RepairCandidate[] {
  const normalized = normalizeForRepair(garbled);
  return REPAIR_CATALOGUE.map((entry) => ({
    entry,
    confidence: repairSimilarity(
      normalized,
      normalizeForRepair(entry.phrase),
    ),
  })).sort((a, b) => b.confidence - a.confidence);
}

/**
 * Decide what to say about a garbled transcript: one clear
 * winner, a two-way clarification, or an honest no-match.
 * This never executes anything; it only classifies.
 */
export function decideRepair(garbled: string): RepairDecision {
  const ranked = rankRepairCandidates(garbled);
  const [top, second] = ranked;
  if (!top || top.confidence < REPAIR_SUGGESTION_FLOOR) {
    return { kind: 'none', suggestions: [], ranked };
  }
  if (
    second &&
    top.confidence >= 0.5 &&
    second.confidence >= 0.5 &&
    top.confidence - second.confidence <= REPAIR_AMBIGUITY_MARGIN
  ) {
    return { kind: 'ambiguous', candidates: [top, second], ranked };
  }
  if (top.confidence >= REPAIR_CLEAR_THRESHOLD) {
    return { kind: 'clear', candidate: top, ranked };
  }
  return {
    kind: 'none',
    suggestions: ranked
      .filter((c) => c.confidence >= REPAIR_SUGGESTION_FLOOR)
      .slice(0, 2),
    ranked,
  };
}

function percent(confidence: number): string {
  return `${Math.round(confidence * 100)} percent`;
}

/**
 * The spoken repair answer. It NEVER runs the repaired
 * command: a clear winner is read back for the user to say
 * themselves, an ambiguous pair becomes a clarification
 * question, and a destructive winner carries an explicit
 * warning plus the instruction to say the full command
 * themselves. Hindi asks are answered in Devanagari.
 */
export function formatRepairAnswer(
  garbled: string,
  language: IntentRepairLanguage = 'en',
): string {
  const decision = decideRepair(garbled);
  // Echo back only a bounded slice: the answer is spoken,
  // so a huge transcript must not become a huge utterance.
  const trimmed = garbled.trim();
  const heard =
    trimmed.length > MAX_REPAIR_INPUT_CHARS
      ? `${trimmed.slice(0, MAX_REPAIR_INPUT_CHARS)}…`
      : trimmed;
  if (language === 'hi') {
    if (decision.kind === 'clear') {
      const { entry, confidence } = decision.candidate;
      const base =
        `मुझे लगा आपने "${heard}" कहा। शायद आपका मतलब था: ` +
        `"${entry.phrase}" — ${entry.description} ` +
        `(भरोसा ${percent(confidence).replace(' percent', ' प्रतिशत')})। ` +
        `मैंने कुछ नहीं चलाया।`;
      const templateNote = entry.template
        ? ' पूरा करते हुए बाकी हिस्सा भी बोलिए।'
        : '';
      return entry.destructive
        ? `${base} सावधान: यह एक खतरनाक command है जो कुछ बदल या ` +
            `मिटा सकती है। अगर सच में यही चाहिए, तो पूरा command ` +
            `खुद बोलिए: "${entry.phrase}"।${templateNote}`
        : `${base} अगर यही चाहिए, तो खुद बोलिए: "${entry.phrase}"।${templateNote}`;
    }
    if (decision.kind === 'ambiguous') {
      const [first, second] = decision.candidates;
      return (
        `मुझे लगा आपने "${heard}" कहा, पर यह साफ़ नहीं है। ` +
        `क्या आपका मतलब था 1: "${first.entry.phrase}" ` +
        `(${first.entry.description}), या 2: ` +
        `"${second.entry.phrase}" (${second.entry.description})? ` +
        `मैंने कुछ नहीं चलाया। सही command फिर से साफ़ बोलिए।`
      );
    }
    const suggestions = decision.suggestions
      .map((c) => `"${c.entry.phrase}"`)
      .join(' या ');
    return (
      `मुझे लगा आपने "${heard}" कहा, पर मैं इसे ठीक नहीं कर पाया।` +
      (suggestions
        ? ` सबसे करीब ये थे: ${suggestions}।`
        : '') +
      ` मैंने कुछ नहीं चलाया। command फिर से साफ़ बोलिए, या ` +
      `"help" बोलकर phrases सुनिए।`
    );
  }
  if (decision.kind === 'clear') {
    const { entry, confidence } = decision.candidate;
    const base =
      `I heard "${heard}". You probably meant: "${entry.phrase}" — ` +
      `${entry.description} (${percent(confidence)} confident). ` +
      `I have not run anything.`;
    const templateNote = entry.template
      ? ' Add the missing part when you say it.'
      : '';
    return entry.destructive
      ? `${base} Warning: that is a destructive command — it ` +
          `changes or deletes things. If you really want it, say ` +
          `the full command yourself: "${entry.phrase}".${templateNote}`
      : `${base} If that is what you want, say it yourself: ` +
          `"${entry.phrase}".${templateNote}`;
  }
  if (decision.kind === 'ambiguous') {
    const [first, second] = decision.candidates;
    return (
      `I heard "${heard}", but that is ambiguous. Did you mean ` +
      `1: "${first.entry.phrase}" (${first.entry.description}), ` +
      `or 2: "${second.entry.phrase}" (${second.entry.description})? ` +
      `I have not run anything. Say the command again clearly.`
    );
  }
  const suggestions = decision.suggestions
    .map((c) => `"${c.entry.phrase}"`)
    .join(' or ');
  return (
    `I heard "${heard}", but I could not repair that.` +
    (suggestions ? ` The nearest commands were: ${suggestions}.` : '') +
    ` I have not run anything. Say the command again clearly, ` +
    `or say "help" to hear the phrases.`
  );
}

/**
 * Common mishearings the repair knows, spoken on request.
 * Examples only — the full confusion table is larger.
 */
export function formatKnownMishearings(
  language: IntentRepairLanguage = 'en',
): string {
  if (language === 'hi') {
    return (
      'Command repair ये आम गलत-सुनाइयाँ जानता है: "reed" मतलब ' +
      'read, "fail" मतलब file, "rite" मतलब write, "clothes" ' +
      'मतलब close, "safe" मतलब save, "lion" मतलब line, ' +
      '"era" मतलब error, "comet" मतलब commit, "bush" मतलब ' +
      'push। Hinglish भी: "kholo" या "khol do" मतलब open, ' +
      '"batao" या "bata do" मतलब read, "band karo" मतलब ' +
      'close। Devanagari भी: खोलो, बताओ, पढ़ो, बंद करो, ' +
      'फ़ाइल, लाइन, गलती। कहिए: "repair this command" और ' +
      'उसके बाद बिगड़ा हुआ command।'
    );
  }
  return (
    'Command repair knows these common mishearings: "reed" for ' +
    'read, "fail" for file, "rite" for write, "clothes" for ' +
    'close, "safe" for save, "lion" for line, "era" for error, ' +
    '"comet" for commit, "bush" for push, "get status" for git ' +
    'status. Hinglish too: "kholo" or "khol do" for open, ' +
    '"batao" or "bata do" for read, "band karo" for close, ' +
    'and Devanagari: खोलो, बताओ, पढ़ो, बंद करो, फ़ाइल, लाइन, ' +
    'गलती. Say "repair this command" followed by the garbled ' +
    'command, and I will tell you what you probably meant.'
  );
}

/**
 * How command repair works and its limits, spoken on request.
 * The never-executes rule is stated first and last.
 */
export function formatRepairExplanation(
  language: IntentRepairLanguage = 'en',
): string {
  if (language === 'hi') {
    return (
      'Command repair ऐसे काम करता है: जब speech recognition ' +
      'आपका command गलत सुन ले, तो कहिए "ye command theek ' +
      'karo" और उसके बाद बिगड़ा हुआ command। मैं आम ' +
      'गलत-सुनाइयाँ ठीक करके ' +
      `${REPAIR_CATALOGUE.length} मुख्य commands से मिलाता हूँ। ` +
      'एक साफ़ मतलब मिले तो मैं उसे बोलकर बताता हूँ; दो करीब ' +
      'मतलब हों तो मैं पूछता हूँ कि कौन-सा; कुछ करीब न हो तो ' +
      'मैं साफ़ कहता हूँ कि ठीक नहीं कर पाया। सबसे ज़रूरी: ' +
      'repair कभी command चलाता नहीं है — खतरनाक command पर ' +
      'मैं चेतावनी देता हूँ और पूरा command आपको खुद बोलना ' +
      'होता है। सीमा यह है कि मैं सिर्फ़ मुख्य commands ' +
      'जानता हूँ, हर phrase नहीं।'
    );
  }
  return (
    'Command repair works like this: when speech recognition ' +
    'mishears you, say "repair this command" followed by the ' +
    'garbled command. I fix common mishearings — English ' +
    'homophones like reed for read and fail for file, ' +
    'Hinglish like khol do for open and bata do for read, and ' +
    `Devanagari variants — then match against ${REPAIR_CATALOGUE.length} ` +
    'core Blind Coders commands. One clear match, I read it ' +
    'back; two close matches, I ask which one you meant; ' +
    'nothing close, I honestly say I could not repair it. ' +
    'Most important: repair never runs the command for you — ' +
    'for a destructive command I warn you, and you must say ' +
    'the full command yourself. The limit is that I only know ' +
    'the core commands, not every phrase.'
  );
}
