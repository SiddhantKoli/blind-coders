/**
 * Refactor-by-voice helpers — pure TypeScript, no VS Code dependency.
 *
 * Rename and quick-fix are preview-then-confirm flows: the language
 * server proposes a workspace edit, the user hears exactly how many
 * places in how many files would change (and where), and nothing is
 * applied until they say yes. The spoken summaries, the quick-fix
 * filtering/choice resolution, and the preview expiry live here so
 * they are unit-testable without a VS Code host; refactorHandlers.ts
 * does the provider calls and the applying.
 */

/** A rename / quick-fix preview stops being answerable after this. */
export const REFACTOR_PREVIEW_TTL_MS = 2 * 60 * 1000;

/** Quick fixes spoken in one list; the rest are counted, not dumped. */
export const QUICK_FIX_LIST_LIMIT = 10;

/** Files named in one spoken edit summary; the rest are counted. */
export const EDIT_SUMMARY_FILE_LIMIT = 5;

/** Lines named per file in one spoken edit summary. */
export const EDIT_SUMMARY_LINE_LIMIT = 6;

export function isRefactorPreviewExpired(
  createdAt: number,
  now: number,
  ttlMs: number = REFACTOR_PREVIEW_TTL_MS,
): boolean {
  return now - createdAt > ttlMs;
}

/** One place an edit would touch. `line` is 1-based, as spoken. */
export interface EditSite {
  file: string;
  line: number;
}

export interface EditFileSummary {
  file: string;
  count: number;
  /** Sorted, de-duplicated 1-based lines. */
  lines: number[];
}

export interface EditSummary {
  total: number;
  fileCount: number;
  files: EditFileSummary[];
}

/**
 * Group edit sites by file, preserving first-seen file order (the
 * language server's order, usually definition file first) and
 * sorting each file's lines. Counts are edit counts, so two edits
 * on one line count twice but name the line once.
 */
export function summarizeEditSites(sites: EditSite[]): EditSummary {
  const byFile = new Map<string, EditFileSummary>();
  for (const site of sites) {
    let entry = byFile.get(site.file);
    if (!entry) {
      entry = { file: site.file, count: 0, lines: [] };
      byFile.set(site.file, entry);
    }
    entry.count += 1;
    if (!entry.lines.includes(site.line)) {
      entry.lines.push(site.line);
    }
  }
  const files = [...byFile.values()];
  for (const file of files) {
    file.lines.sort((a, b) => a - b);
  }
  return { total: sites.length, fileCount: files.length, files };
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function spokenLines(lines: number[]): string {
  const shown = lines.slice(0, EDIT_SUMMARY_LINE_LIMIT);
  const extra = lines.length - shown.length;
  const label = lines.length === 1 ? 'line' : 'lines';
  return (
    `${label} ${shown.join(', ')}` +
    (extra > 0 ? `, and ${plural(extra, 'more line')}` : '')
  );
}

/**
 * "4 places in 2 files: auth.js lines 1, 3; index.ts line 2" — the
 * where of a preview, capped so a huge rename stays one utterance.
 */
export function formatEditSummary(summary: EditSummary): string {
  if (summary.total === 0) {
    return 'no places';
  }
  const shown = summary.files.slice(0, EDIT_SUMMARY_FILE_LIMIT);
  const extraFiles = summary.files.length - shown.length;
  const places = shown
    .map((file) => `${file.file} ${spokenLines(file.lines)}`)
    .join('; ');
  return (
    `${plural(summary.total, 'place')} in ${plural(summary.fileCount, 'file')}: ` +
    places +
    (extraFiles > 0 ? `; and ${plural(extraFiles, 'more file')}` : '')
  );
}

/** The full spoken rename preview, ending with how to answer it. */
export function formatRenamePreview(
  oldName: string,
  newName: string,
  summary: EditSummary,
): string {
  return (
    `Rename ${oldName} to ${newName}: ${formatEditSummary(summary)}. ` +
    'Nothing is renamed yet. Say confirm rename, or yes, to rename ' +
    'everywhere, or cancel rename to leave it as it is.'
  );
}

// --- Code actions: quick fixes and organize imports ------------------------

/** The slice of a VS Code code action the pure helpers look at. */
export interface CodeActionLike {
  title: string;
  kind?: string;
  isPreferred?: boolean;
  disabled?: boolean;
}

/** Strip codicon markers ("$(sparkle) Fix it") a title may carry. */
export function cleanActionTitle(title: string): string {
  return title
    .replace(/\$\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isQuickFixKind(kind: string | undefined): boolean {
  return kind === 'quickfix' || (kind?.startsWith('quickfix.') ?? false);
}

export function isOrganizeImportsAction(action: CodeActionLike): boolean {
  return (
    action.kind === 'source.organizeImports' ||
    (action.kind?.startsWith('source.organizeImports.') ?? false) ||
    /^organize imports\b/i.test(cleanActionTitle(action.title))
  );
}

/**
 * The quick fixes worth offering: quickfix-kind only (never a
 * refactor or source action wearing a fix's clothes), enabled,
 * de-duplicated by title, preferred ones first, provider order
 * otherwise. Actions with no kind at all are kept only when the
 * provider was asked for quick fixes specifically — the caller
 * passes `kindlessAreQuickFixes` for that case, because some
 * servers omit the kind on genuine fixes.
 */
export function filterQuickFixes<T extends CodeActionLike>(
  actions: T[],
  kindlessAreQuickFixes = false,
): T[] {
  const seen = new Set<string>();
  const kept: T[] = [];
  for (const action of actions) {
    if (action.disabled) {
      continue;
    }
    const title = cleanActionTitle(action.title);
    if (!title) {
      continue;
    }
    const qualifies =
      isQuickFixKind(action.kind) ||
      (kindlessAreQuickFixes && !action.kind);
    if (!qualifies) {
      continue;
    }
    const key = title.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    kept.push(action);
  }
  // Stable partition: preferred first, provider order within each half.
  return [
    ...kept.filter((action) => action.isPreferred),
    ...kept.filter((action) => !action.isPreferred),
  ];
}

/** The organize-imports action among `actions`, if one is offered. */
export function findOrganizeImportsAction<T extends CodeActionLike>(
  actions: T[],
): T | undefined {
  return actions.find(
    (action) => !action.disabled && isOrganizeImportsAction(action),
  );
}

/**
 * "3 quick fixes here. 1: Add missing import. 2: … Say apply quick
 * fix, then the number, and I will read it back before applying."
 */
export function formatQuickFixList(
  titles: string[],
  where = 'here',
): string {
  if (titles.length === 0) {
    return `No quick fixes ${where}.`;
  }
  const shown = titles.slice(0, QUICK_FIX_LIST_LIMIT);
  const extra = titles.length - shown.length;
  const numbered = shown
    .map((title, index) => `${index + 1}: ${cleanActionTitle(title)}`)
    .join('. ');
  return (
    `${titles.length} quick fix${titles.length === 1 ? '' : 'es'} ${where}. ${numbered}.` +
    (extra > 0 ? ` And ${extra} more, not read out.` : '') +
    ' Say apply quick fix, then the number, and I will read it back ' +
    'before applying anything.'
  );
}

const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  // Hindi / Hinglish ordinals, for "pehla quick fix lagao".
  'पहला': 1, 'पहली': 1, pehla: 1, pehli: 1,
  'दूसरा': 2, 'दूसरी': 2, dusra: 2, dusri: 2, doosra: 2,
  'तीसरा': 3, 'तीसरी': 3, teesra: 3, teesri: 3,
  'चौथा': 4, 'चौथी': 4, chautha: 4, chauthi: 4,
  'पाँचवाँ': 5, 'पांचवां': 5, paanchwa: 5, panchwa: 5,
  'छठा': 6, chhatha: 6,
  'सातवाँ': 7, 'सातवां': 7, saatwa: 7,
  'आठवाँ': 8, 'आठवां': 8, aathwa: 8,
  'नौवाँ': 9, 'नौवां': 9, nauwa: 9,
  'दसवाँ': 10, 'दसवां': 10, daswa: 10,
  'आखिरी': -1, 'अंतिम': -1, aakhiri: -1, antim: -1, last: -1,
};

export type QuickFixChoice =
  | { status: 'ok'; index: number }
  | { status: 'ambiguous'; indices: number[] }
  | { status: 'none' };

/**
 * Resolve what the user said after "apply quick fix" — a number
 * ("2", "number two" arrives pre-parsed), an ordinal ("second",
 * "pehla", "last"), or words from a title ("add missing import").
 * A title fragment matching several fixes is ambiguous and is
 * refused, never guessed: applying the wrong fix by voice is worse
 * than asking again.
 */
export function resolveQuickFixChoice(
  choice: string | number | undefined,
  titles: string[],
): QuickFixChoice {
  if (titles.length === 0 || choice === undefined) {
    return { status: 'none' };
  }
  if (typeof choice === 'number') {
    return choice >= 1 && choice <= titles.length
      ? { status: 'ok', index: choice - 1 }
      : { status: 'none' };
  }
  const wanted = choice.trim().toLowerCase().replace(/[?.!]+$/, '');
  if (!wanted) {
    return { status: 'none' };
  }
  const ordinal = ORDINALS[wanted];
  if (ordinal !== undefined) {
    const index = ordinal === -1 ? titles.length - 1 : ordinal - 1;
    return index >= 0 && index < titles.length
      ? { status: 'ok', index }
      : { status: 'none' };
  }
  const cleaned = titles.map((title) => cleanActionTitle(title).toLowerCase());
  const exact = cleaned.indexOf(wanted);
  if (exact >= 0) {
    return { status: 'ok', index: exact };
  }
  const partial = cleaned
    .map((title, index) => (title.includes(wanted) ? index : -1))
    .filter((index) => index >= 0);
  if (partial.length === 1) {
    return { status: 'ok', index: partial[0] };
  }
  if (partial.length > 1) {
    return { status: 'ambiguous', indices: partial };
  }
  return { status: 'none' };
}

/**
 * The spoken quick-fix preview. `summary` is undefined when the fix
 * runs a command instead of carrying an edit — then only its title
 * can be read back, and the preview says so honestly.
 */
export function formatQuickFixPreview(
  title: string,
  summary: EditSummary | undefined,
): string {
  const name = cleanActionTitle(title);
  const what = summary
    ? `It changes ${formatEditSummary(summary)}.`
    : 'It runs a command from the language server, so I cannot ' +
      'list the places it will change.';
  return (
    `Quick fix: ${name}. ${what} Nothing is applied yet. ` +
    'Say confirm quick fix, or yes, to apply it, or cancel quick ' +
    'fix to leave the code as it is.'
  );
}

/** Spoken outcome of a format that actually changed something. */
export function formatFormatOutcome(
  scope: 'document' | 'selection',
  editCount: number,
  fileName: string,
): string {
  const what = scope === 'document' ? `Formatted ${fileName}` : 'Formatted the selection';
  return `${what}: ${plural(editCount, 'change')}. Say undo to take it back.`;
}
