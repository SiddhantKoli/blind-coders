/**
 * What's-new discoverability catalogue — pure TypeScript, no
 * VS Code dependency.
 *
 * Hundreds of voice commands are undiscoverable by voice:
 * a blind user cannot scan a menu of new features. This
 * curated catalogue tours the newest capabilities, each
 * with a plain-language one-liner and ONE exact example
 * phrase to try. Every example phrase is run through the
 * real parser in whatsNew.test.ts, so the tour can never
 * advertise a dead phrase (the same promise help.ts makes).
 *
 * The tour is grouped by area and capped: it speaks the
 * first groups in full, then honestly says how many more
 * there are and which area to ask for, instead of dumping
 * everything in one utterance. Asking by area speaks that
 * whole group. "Surprise me" picks one entry by a supplied
 * seed (the handler passes the day of the year), so the
 * pick is deterministic and testable, and rotates daily.
 *
 * Hindi answers are Devanagari; example phrases are spoken
 * verbatim in both languages, because they are what the
 * user must say.
 */

export type WhatsNewLanguage = 'en' | 'hi';

export interface WhatsNewEntry {
  /** Stable id, e.g. "test-names". */
  id: string;
  /** Area id this entry belongs to, e.g. "testing". */
  area: string;
  /** Plain-language one-liner, English. */
  summaryEn: string;
  /** Plain-language one-liner, Devanagari Hindi. */
  summaryHi: string;
  /** ONE exact phrase the parser really understands. */
  example: string;
}

export interface WhatsNewArea {
  id: string;
  labelEn: string;
  labelHi: string;
  /** Words a user might say for this area. */
  synonyms: string[];
}

/** Areas in tour order. */
export const WHATS_NEW_AREAS: WhatsNewArea[] = [
  {
    id: 'testing',
    labelEn: 'testing',
    labelHi: 'testing',
    synonyms: ['testing', 'tests', 'test'],
  },
  {
    id: 'git',
    labelEn: 'git',
    labelHi: 'git',
    synonyms: ['git', 'github', 'commits', 'changes'],
  },
  {
    id: 'reading',
    labelEn: 'reading code',
    labelHi: 'code पढ़ना',
    synonyms: ['reading', 'read', 'code', 'reading code'],
  },
  {
    id: 'errors',
    labelEn: 'errors',
    labelHi: 'errors',
    synonyms: ['errors', 'error', 'problems'],
  },
  {
    id: 'config',
    labelEn: 'config files',
    labelHi: 'config files',
    synonyms: ['config', 'configuration', 'config files', 'settings files'],
  },
  {
    id: 'planning',
    labelEn: 'planning',
    labelHi: 'planning',
    synonyms: ['planning', 'workflows', 'workflow', 'plans', 'plan'],
  },
];

export const WHATS_NEW_CATALOGUE: WhatsNewEntry[] = [
  // Testing.
  {
    id: 'test-results',
    area: 'testing',
    summaryEn: 'I can explain a test results file: failures, slowest tests, and what to fix first',
    summaryHi: 'मैं test results file समझा सकता हूँ: failures, सबसे धीमे tests, और पहले क्या ठीक करें',
    example: 'explain these test results',
  },
  {
    id: 'test-gap',
    area: 'testing',
    summaryEn: 'I can find source files that have no tests at all',
    summaryHi: 'मैं वे source files ढूँढ सकता हूँ जिनके कोई tests नहीं हैं',
    example: 'which files have no tests',
  },
  {
    id: 'test-names',
    area: 'testing',
    summaryEn: 'I can read the outline of test names in the open file, including skipped and focused tests',
    summaryHi: 'मैं खुली file के test names की outline पढ़ सकता हूँ, skipped और focused tests समेत',
    example: 'what tests are in this file',
  },
  // Git.
  {
    id: 'diff-risk',
    area: 'git',
    summaryEn: 'I can review your uncommitted changes for risks before you commit',
    summaryHi: 'मैं commit से पहले आपके बदलावों में risks जाँच सकता हूँ',
    example: 'review my changes for risks',
  },
  {
    id: 'hot-files',
    area: 'git',
    summaryEn: 'I can tell you which files and folders change the most, and which files change together',
    summaryHi: 'मैं बता सकता हूँ कौन सी files सबसे ज़्यादा बदलती हैं और कौन सी साथ-साथ बदलती हैं',
    example: 'which files change the most',
  },
  {
    id: 'release-notes',
    area: 'git',
    summaryEn: 'I can draft release notes from your git history since the last release',
    summaryHi: 'मैं पिछले release के बाद की git history से release notes का draft बना सकता हूँ',
    example: 'draft release notes',
  },
  // Reading code.
  {
    id: 'complexity',
    area: 'reading',
    summaryEn: 'I can explain how complex a file is and which functions are the hardest to follow',
    summaryHi: 'मैं बता सकता हूँ कोई file कितनी complex है और कौन से functions सबसे कठिन हैं',
    example: 'how complex is this file',
  },
  {
    id: 'api-surface',
    area: 'reading',
    summaryEn: 'I can list what a module exports, its public API surface',
    summaryHi: 'मैं बता सकता हूँ कोई module क्या export करता है, उसका public API',
    example: 'what does this module export',
  },
  {
    id: 'listening-budget',
    area: 'reading',
    summaryEn: 'I can summarise a file to fit a listening budget, like thirty seconds',
    summaryHi: 'मैं किसी file का सार तय समय में सुना सकता हूँ, जैसे तीस seconds में',
    example: 'summarise this file in thirty seconds',
  },
  {
    id: 'where-was-i',
    area: 'reading',
    summaryEn: 'I can catch you up on where you left off: open files, unsaved work, and what needs attention',
    summaryHi: 'मैं बता सकता हूँ आप कहाँ रुके थे: खुली files, unsaved काम, और किस पर ध्यान चाहिए',
    example: 'where was i',
  },
  // Errors.
  {
    id: 'error-memory',
    area: 'errors',
    summaryEn: 'I can remember errors you have seen before and the fix that worked',
    summaryHi: 'मैं पहले देखे errors और उनका काम आया fix याद रख सकता हूँ',
    example: 'have i seen this error before',
  },
  {
    id: 'intent-repair',
    area: 'errors',
    summaryEn: 'When I mishear a command, I can repair it and list the mishearings I know',
    summaryHi: 'जब मैं कोई command गलत सुनूँ, तो मैं उसे सुधार सकता हूँ और जानी-पहचानी गलतियाँ बता सकता हूँ',
    example: 'list common mishearings',
  },
  // Config files.
  {
    id: 'lockfile-health',
    area: 'config',
    summaryEn: 'I can explain a dependency lockfile: duplicates and packages that run install scripts',
    summaryHi: 'मैं dependency lockfile समझा सकता हूँ: duplicate packages और install scripts चलाने वाले packages',
    example: 'explain this lockfile',
  },
  {
    id: 'env-usage',
    area: 'config',
    summaryEn: 'I can list which environment variables your code uses, by name only, never values',
    summaryHi: 'मैं बता सकता हूँ आपका code कौन से environment variables इस्तेमाल करता है, सिर्फ़ नाम, values कभी नहीं',
    example: 'what environment variables does this code use',
  },
  {
    id: 'keybinding-conflicts',
    area: 'config',
    summaryEn: 'I can check your keybindings for conflicts',
    summaryHi: 'मैं आपकी keybindings में conflicts जाँच सकता हूँ',
    example: 'check my keybindings for conflicts',
  },
  {
    id: 'dockerfile-reader',
    area: 'config',
    summaryEn: 'I can explain a Dockerfile in plain language',
    summaryHi: 'मैं Dockerfile को आसान भाषा में समझा सकता हूँ',
    example: 'explain this dockerfile',
  },
  {
    id: 'tsconfig-reader',
    area: 'config',
    summaryEn: 'I can explain a tsconfig and what its settings mean',
    summaryHi: 'मैं tsconfig और उसकी settings का मतलब समझा सकता हूँ',
    example: 'explain this tsconfig',
  },
  {
    id: 'cron-reader',
    area: 'config',
    summaryEn: 'I can explain a cron expression and when it runs',
    summaryHi: 'मैं cron expression समझा सकता हूँ और बता सकता हूँ वह कब चलता है',
    example: 'explain this cron expression',
  },
  // Planning.
  {
    id: 'workflow-planner',
    area: 'planning',
    summaryEn: 'I can plan a multi-step workflow, like shipping a release, and walk you through it',
    summaryHi: 'मैं कई steps वाला workflow plan कर सकता हूँ, जैसे release भेजना, और आपको साथ-साथ ले जा सकता हूँ',
    example: 'list workflows',
  },
];

/** Most entries the grouped tour speaks before it stops and
 * honestly points at the remaining areas. */
export const WHATS_NEW_TOUR_CAP = 12;

export function entriesForArea(areaId: string): WhatsNewEntry[] {
  return WHATS_NEW_CATALOGUE.filter((entry) => entry.area === areaId);
}

/** Resolve what the user said for an area, if it is one. */
export function resolveWhatsNewArea(
  raw: string | undefined,
): WhatsNewArea | undefined {
  const wanted = (raw ?? '').trim().toLowerCase().replace(/[?.!]+$/, '');
  if (!wanted) {
    return undefined;
  }
  return WHATS_NEW_AREAS.find(
    (area) => area.id === wanted || area.synonyms.includes(wanted),
  );
}

function summary(entry: WhatsNewEntry, language: WhatsNewLanguage): string {
  return language === 'hi' ? entry.summaryHi : entry.summaryEn;
}

function label(area: WhatsNewArea, language: WhatsNewLanguage): string {
  return language === 'hi' ? area.labelHi : area.labelEn;
}

function speakEntry(entry: WhatsNewEntry, language: WhatsNewLanguage): string {
  return language === 'hi'
    ? `${summary(entry, language)}। कहकर देखिए: "${entry.example}"।`
    : `${summary(entry, language)}. Try saying: "${entry.example}".`;
}

/**
 * The grouped tour: areas in order, entries in full, capped
 * at WHATS_NEW_TOUR_CAP spoken entries. Whatever the cap
 * leaves out is named honestly, with the area phrase that
 * reaches it.
 */
export function formatWhatsNewTour(
  language: WhatsNewLanguage = 'en',
): string {
  const total = WHATS_NEW_CATALOGUE.length;
  const parts: string[] = [
    language === 'hi'
      ? `कुल ${total} नई क्षमताएँ हैं, ${WHATS_NEW_AREAS.length} areas में।`
      : `There are ${total} new capabilities across ${WHATS_NEW_AREAS.length} areas.`,
  ];
  let spoken = 0;
  const remainingAreas: WhatsNewArea[] = [];
  for (const area of WHATS_NEW_AREAS) {
    const entries = entriesForArea(area.id);
    if (spoken + entries.length > WHATS_NEW_TOUR_CAP) {
      remainingAreas.push(area);
      continue;
    }
    spoken += entries.length;
    const heading =
      language === 'hi'
        ? `${label(area, language)} में:`
        : `For ${label(area, language)}:`;
    parts.push(`${heading} ${entries.map((e) => speakEntry(e, language)).join(' ')}`);
  }
  if (remainingAreas.length > 0) {
    const remaining = total - spoken;
    const names = remainingAreas.map((a) => label(a, language)).join(', ');
    const first = remainingAreas[0];
    parts.push(
      language === 'hi'
        ? `और ${remaining} क्षमताएँ ${names} में हैं। सुनने के लिए कहिए: "what's new for ${first.id}"।`
        : `And ${remaining} more in ${names}. Say "what's new for ${first.id}" to hear those.`,
    );
  }
  return parts.join(' ');
}

/**
 * One area in full, or an honest list of the areas when the
 * user named one that does not exist.
 */
export function formatWhatsNewArea(
  rawArea: string | undefined,
  language: WhatsNewLanguage = 'en',
): string {
  const area = resolveWhatsNewArea(rawArea);
  if (!area) {
    const ids = WHATS_NEW_AREAS.map((a) => a.id).join(', ');
    if (!(rawArea ?? '').trim()) {
      // Palette entry with no area named: list the areas
      // and the phrase that reaches each one.
      return language === 'hi'
        ? `areas हैं: ${ids}। किसी एक के लिए कहिए: "what's new for testing"।`
        : `The areas are: ${ids}. Say "what's new for testing" to hear one area.`;
    }
    const said = (rawArea ?? '').trim();
    const echo = said.length > 40 ? `${said.slice(0, 40)}…` : said;
    return language === 'hi'
      ? `"${echo}" नाम का कोई area नहीं है। areas हैं: ${ids}। कहकर देखिए: "what's new for testing"।`
      : `I don't have a "${echo}" area. The areas are: ${ids}. Try saying: "what's new for testing".`;
  }
  const entries = entriesForArea(area.id);
  const heading =
    language === 'hi'
      ? `${label(area, language)} में ${entries.length} नई क्षमताएँ हैं:`
      : `There are ${entries.length} new capabilities for ${label(area, language)}:`;
  return `${heading} ${entries.map((e) => speakEntry(e, language)).join(' ')}`;
}

/**
 * Deterministic surprise pick: the same seed always picks
 * the same entry; consecutive seeds rotate through the
 * whole catalogue. The handler passes the day of the year,
 * so the surprise changes daily and is stable within a day.
 */
export function surpriseEntry(seed: number): WhatsNewEntry {
  const n = WHATS_NEW_CATALOGUE.length;
  const index = ((Math.trunc(seed) % n) + n) % n;
  return WHATS_NEW_CATALOGUE[index];
}

export function formatSurpriseCommand(
  seed: number,
  language: WhatsNewLanguage = 'en',
): string {
  const entry = surpriseEntry(seed);
  const area = WHATS_NEW_AREAS.find((a) => a.id === entry.area);
  const areaLabel = area ? label(area, language) : entry.area;
  return language === 'hi'
    ? `आज का surprise command, ${areaLabel} से: ${speakEntry(entry, language)} कल एक और मिलेगा।`
    : `Today's surprise command, from ${areaLabel}: ${speakEntry(entry, language)} A different one tomorrow.`;
}
