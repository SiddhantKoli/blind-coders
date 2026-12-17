/**
 * "Where was I" reorientation briefing — pure TypeScript, no
 * VS Code dependency.
 *
 * After an interruption a blind developer cannot glance at the
 * screen to recover context, so one command speaks a structured
 * catch-up built from a plain snapshot object the handlers gather
 * (active editor, open tabs, diagnostics, read-only git status,
 * last spoken command). Sections are ranked — where you are,
 * what needs attention, what is open, git, last command — and
 * capped, so the briefing stays one listenable utterance.
 *
 * Honesty rules: a missing part is spoken as unknown or not
 * available, never silently dropped and never invented; "nothing
 * needs attention" is only claimed when every source was actually
 * checked. Secret-looking filenames (the shared isSecretPath list
 * from codebase.ts) are named generically as "a secret file" —
 * the real name is never spoken. Read-only: nothing here changes
 * anything. Hindi answers are Devanagari.
 */

import { isSecretPath } from './codebase';
import { redactSecrets } from './redact';

export type WhereWasILanguage = 'en' | 'hi';

/** Open editors named aloud before the rest are only counted. */
export const WHERE_WAS_I_EDITOR_CAP = 8;
/** Hard cap on any one spoken briefing, in characters. */
export const WHERE_WAS_I_MAX_CHARS = 1400;

export interface OpenEditorSnapshot {
  /** Workspace-relative path or tab label, as gathered. */
  name: string;
  dirty?: boolean;
  active?: boolean;
}

export interface DiagnosticsSnapshot {
  errors: number;
  warnings: number;
  /** File with the most errors, when there is at least one. */
  worstFile?: string;
  worstErrors?: number;
}

export interface GitSnapshot {
  branch?: string;
  ahead?: number;
  behind?: number;
  /** Changed plus untracked files in the working tree. */
  uncommitted?: number;
}

export interface WhereWasISnapshot {
  /** Active file path; null = no editor open, undefined = unknown. */
  activeFile?: string | null;
  /** 1-based cursor line in the active file. */
  activeLine?: number;
  /** Characters in the current selection; 0 or absent = none. */
  selectionChars?: number;
  /** Lines the selection spans, when it spans more than one. */
  selectionLines?: number;
  /** Open editors; undefined = could not be read. */
  openEditors?: OpenEditorSnapshot[];
  /** Unsaved (dirty) editor count; undefined = unknown. */
  unsavedCount?: number;
  /** Workspace diagnostics; undefined = could not be read. */
  diagnostics?: DiagnosticsSnapshot;
  /**
   * Git state; null = no folder or not a repository (see
   * gitUnavailableReason), undefined = could not be read.
   */
  git?: GitSnapshot | null;
  gitUnavailableReason?: 'noFolder' | 'notRepo' | 'failed';
  /** Last voice command label; null = none yet, undefined = unknown. */
  lastCommand?: string | null;
  /** Local hour 0-23 for the greeting; absent = no greeting. */
  hour?: number;
}

function clean(text: string, cap: number): string {
  // Branch names, last commands and file names are spoken:
  // a credential-shaped one is redacted before the cap can
  // split it into a speakable fragment (audit39 fuzz).
  const flat = redactSecrets(text, []).replace(/\s+/g, ' ').trim();
  return flat.length > cap ? `${flat.slice(0, cap - 1)}…` : flat;
}

/**
 * A filename safe to speak: secret-looking paths (the shared
 * isSecretPath policy) become the generic "a secret file", so a
 * briefing overheard or logged never names one.
 */
export function speakableFileName(
  name: string,
  language: WhereWasILanguage = 'en',
): string {
  if (isSecretPath(name)) {
    return language === 'hi' ? 'एक secret file' : 'a secret file';
  }
  return clean(name, 80);
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function greeting(
  hour: number | undefined,
  language: WhereWasILanguage,
): string {
  if (hour === undefined || hour < 0 || hour > 23) {
    return '';
  }
  if (language === 'hi') {
    if (hour < 12) {
      return 'सुप्रभात। ';
    }
    if (hour < 17) {
      return 'नमस्ते। ';
    }
    return 'शुभ संध्या। ';
  }
  if (hour < 12) {
    return 'Good morning. ';
  }
  if (hour < 17) {
    return 'Good afternoon. ';
  }
  return 'Good evening. ';
}

/** Keep the whole briefing listenable: cut at a sentence edge. */
function capSpoken(text: string, language: WhereWasILanguage): string {
  if (text.length <= WHERE_WAS_I_MAX_CHARS) {
    return text;
  }
  const cut = text.slice(0, WHERE_WAS_I_MAX_CHARS);
  const edge = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('। '));
  const kept = edge > 200 ? cut.slice(0, edge + 1) : cut.trimEnd();
  return (
    kept +
    (language === 'hi'
      ? ' बाकी जानकारी इससे लंबी है।'
      : ' The rest is longer than one briefing.')
  );
}

function activeSection(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage,
): string {
  if (snapshot.activeFile === undefined) {
    return language === 'hi'
      ? 'कौन सी file खुली है, यह जानकारी उपलब्ध नहीं है।'
      : 'Which file is open is not available.';
  }
  if (snapshot.activeFile === null) {
    return language === 'hi'
      ? 'कोई editor खुला नहीं है।'
      : 'No editor is open.';
  }
  const name = speakableFileName(snapshot.activeFile, language);
  const line =
    snapshot.activeLine !== undefined && snapshot.activeLine > 0
      ? language === 'hi'
        ? `, line ${snapshot.activeLine} पर`
        : `, line ${snapshot.activeLine}`
      : '';
  let selection = '';
  if (snapshot.selectionChars && snapshot.selectionChars > 0) {
    selection =
      language === 'hi'
        ? ` ${snapshot.selectionChars} characters चुने हुए हैं` +
          (snapshot.selectionLines && snapshot.selectionLines > 1
            ? `, ${snapshot.selectionLines} lines में`
            : '') +
          '।'
        : ` ${snapshot.selectionChars} ` +
          `${plural(snapshot.selectionChars, 'character is', 'characters are')} selected` +
          (snapshot.selectionLines && snapshot.selectionLines > 1
            ? ` across ${snapshot.selectionLines} lines`
            : '') +
          '.';
  }
  return language === 'hi'
    ? `आप ${name} में हैं${line}।${selection}`
    : `You are in ${name}${line}.${selection}`;
}

interface AttentionItem {
  rank: number;
  text: string;
}

/**
 * Ranked attention items: errors first, then unsaved work, then
 * uncommitted changes, then warnings, then a behind branch.
 * Also reports which sources could not be checked at all.
 */
function attentionItems(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage,
): { items: AttentionItem[]; unchecked: string[] } {
  const items: AttentionItem[] = [];
  const unchecked: string[] = [];
  const hi = language === 'hi';
  if (snapshot.diagnostics === undefined) {
    unchecked.push(hi ? 'errors' : 'errors');
  } else if (snapshot.diagnostics.errors > 0) {
    const d = snapshot.diagnostics;
    const worst = d.worstFile
      ? hi
        ? `, सबसे ज़्यादा ${speakableFileName(d.worstFile, language)} में (${d.worstErrors ?? d.errors})`
        : `, worst in ${speakableFileName(d.worstFile, language)} with ${d.worstErrors ?? d.errors}`
      : '';
    items.push({
      rank: 1,
      text: hi
        ? `${d.errors} errors हैं${worst}`
        : `${d.errors} ${plural(d.errors, 'error', 'errors')}${worst}`,
    });
  }
  if (snapshot.unsavedCount === undefined) {
    unchecked.push(hi ? 'unsaved files' : 'unsaved files');
  } else if (snapshot.unsavedCount > 0) {
    items.push({
      rank: 2,
      text: hi
        ? `${snapshot.unsavedCount} files unsaved हैं`
        : `${snapshot.unsavedCount} unsaved ${plural(snapshot.unsavedCount, 'file', 'files')}`,
    });
  }
  if (snapshot.git === undefined) {
    unchecked.push('git');
  } else if (snapshot.git !== null) {
    if (snapshot.git.uncommitted !== undefined && snapshot.git.uncommitted > 0) {
      items.push({
        rank: 3,
        text: hi
          ? `${snapshot.git.uncommitted} uncommitted changes हैं`
          : `${snapshot.git.uncommitted} uncommitted ${plural(snapshot.git.uncommitted, 'change', 'changes')}`,
      });
    }
    if (snapshot.git.behind !== undefined && snapshot.git.behind > 0) {
      items.push({
        rank: 5,
        text: hi
          ? `branch ${snapshot.git.behind} commits पीछे है`
          : `the branch is ${snapshot.git.behind} ${plural(snapshot.git.behind, 'commit', 'commits')} behind`,
      });
    }
  }
  if (
    snapshot.diagnostics !== undefined &&
    snapshot.diagnostics.warnings > 0
  ) {
    items.push({
      rank: 4,
      text: hi
        ? `${snapshot.diagnostics.warnings} warnings हैं`
        : `${snapshot.diagnostics.warnings} ${plural(snapshot.diagnostics.warnings, 'warning', 'warnings')}`,
    });
  }
  items.sort((a, b) => a.rank - b.rank);
  return { items, unchecked };
}

function attentionSection(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage,
  standalone: boolean,
): string {
  const hi = language === 'hi';
  const { items, unchecked } = attentionItems(snapshot, language);
  const unknownNote =
    unchecked.length > 0
      ? hi
        ? ` ${unchecked.join(', ')} की जानकारी उपलब्ध नहीं है, इसलिए वह हिस्सा unknown है।`
        : ` ${unchecked.join(', ')} could not be checked, so that part is unknown.`
      : '';
  if (items.length === 0) {
    if (unchecked.length > 0) {
      return hi
        ? `जो जाँचा जा सका, उसमें कुछ ध्यान देने वाला नहीं है।${unknownNote}`
        : `Nothing needs attention in what could be checked.${unknownNote}`;
    }
    return hi
      ? 'कुछ भी ध्यान देने वाला नहीं है: कोई error नहीं, कुछ unsaved नहीं, और working tree साफ़ है।'
      : 'Nothing needs attention: no errors, nothing unsaved, and the working tree is clean.';
  }
  const list = items.map((item) => item.text).join(hi ? '; ' : '; ');
  const head = standalone
    ? hi
      ? 'ध्यान देने वाली बातें, क्रम से: '
      : 'What needs attention, in order: '
    : hi
      ? 'ध्यान दें: '
      : 'Needs attention: ';
  return `${head}${list}${hi ? '।' : '.'}${unknownNote}`;
}

function openSection(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage,
  standalone: boolean,
): string {
  const hi = language === 'hi';
  if (snapshot.openEditors === undefined) {
    return hi
      ? 'कौन से editors खुले हैं, यह जानकारी उपलब्ध नहीं है।'
      : 'Which editors are open is not available.';
  }
  const editors = snapshot.openEditors;
  if (editors.length === 0) {
    return hi ? 'कोई editor खुला नहीं है।' : 'No editors are open.';
  }
  // Dirty editors first within the cap: unsaved work is what a
  // returning developer most needs named, then the active one.
  const ranked = [...editors].sort((a, b) => {
    const score = (e: OpenEditorSnapshot) =>
      (e.dirty ? 2 : 0) + (e.active ? 1 : 0);
    return score(b) - score(a);
  });
  const shown = ranked.slice(0, WHERE_WAS_I_EDITOR_CAP);
  const labels = shown.map((editor) => {
    const name = speakableFileName(editor.name, language);
    const marks: string[] = [];
    if (editor.active) {
      marks.push(hi ? 'active' : 'active');
    }
    if (editor.dirty) {
      marks.push(hi ? 'unsaved' : 'unsaved');
    }
    return marks.length > 0 ? `${name} (${marks.join(', ')})` : name;
  });
  const more = editors.length - shown.length;
  const moreText =
    more > 0
      ? hi
        ? `, और ${more} और`
        : `, and ${more} more`
      : '';
  const unsaved =
    snapshot.unsavedCount !== undefined && snapshot.unsavedCount > 0
      ? hi
        ? ` इनमें ${snapshot.unsavedCount} unsaved हैं।`
        : ` ${snapshot.unsavedCount} of them ${plural(snapshot.unsavedCount, 'is', 'are')} unsaved.`
      : '';
  const head = standalone
    ? hi
      ? `अभी ${editors.length} editors खुले हैं: `
      : `${editors.length} ${plural(editors.length, 'editor is', 'editors are')} open right now: `
    : hi
      ? `${editors.length} editors खुले हैं: `
      : `${editors.length} ${plural(editors.length, 'editor', 'editors')} open: `;
  return `${head}${labels.join(', ')}${moreText}${hi ? '।' : '.'}${unsaved}`;
}

function gitSection(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage,
): string {
  const hi = language === 'hi';
  if (snapshot.git === undefined) {
    return hi
      ? 'Git की स्थिति उपलब्ध नहीं है।'
      : 'Git state is not available.';
  }
  if (snapshot.git === null) {
    if (snapshot.gitUnavailableReason === 'noFolder') {
      return hi
        ? 'कोई folder खुला नहीं है, इसलिए git की जानकारी नहीं है।'
        : 'No folder is open, so there is no git state.';
    }
    if (snapshot.gitUnavailableReason === 'failed') {
      return hi
        ? 'Git की स्थिति पढ़ी नहीं जा सकी।'
        : 'Git state could not be read.';
    }
    return hi
      ? 'यह folder git repository नहीं है।'
      : 'This folder is not a git repository.';
  }
  const git = snapshot.git;
  const parts: string[] = [];
  if (git.branch) {
    parts.push(
      hi
        ? `branch ${clean(git.branch, 80)} है`
        : `on branch ${clean(git.branch, 80)}`,
    );
  } else {
    parts.push(hi ? 'branch का नाम unknown है' : 'branch name unknown');
  }
  if (git.ahead !== undefined && git.ahead > 0) {
    parts.push(
      hi
        ? `${git.ahead} commits आगे`
        : `${git.ahead} ${plural(git.ahead, 'commit', 'commits')} ahead`,
    );
  }
  if (git.behind !== undefined && git.behind > 0) {
    parts.push(
      hi
        ? `${git.behind} commits पीछे`
        : `${git.behind} ${plural(git.behind, 'commit', 'commits')} behind`,
    );
  }
  if (git.uncommitted !== undefined) {
    parts.push(
      git.uncommitted === 0
        ? hi
          ? 'working tree साफ़ है'
          : 'working tree clean'
        : hi
          ? `${git.uncommitted} uncommitted changes`
          : `${git.uncommitted} uncommitted ${plural(git.uncommitted, 'change', 'changes')}`,
    );
  }
  return `${hi ? 'Git: ' : 'Git: '}${parts.join(', ')}${hi ? '।' : '.'}`;
}

function lastCommandSection(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage,
): string {
  const hi = language === 'hi';
  if (snapshot.lastCommand === undefined) {
    return hi
      ? 'आखिरी command की जानकारी उपलब्ध नहीं है।'
      : 'Your last command is not available.';
  }
  if (snapshot.lastCommand === null || !snapshot.lastCommand.trim()) {
    return hi
      ? 'इस session में अभी कोई command नहीं चला है।'
      : 'No command has run yet this session.';
  }
  const label = clean(snapshot.lastCommand, 120);
  return hi
    ? `आपका आखिरी command था: ${label}।`
    : `Your last command was: ${label}.`;
}

/** "Where was I" — the full ranked catch-up briefing. */
export function formatWhereWasI(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage = 'en',
): string {
  const hi = language === 'hi';
  const head =
    greeting(snapshot.hour, language) +
    (hi ? 'आप यहाँ थे। ' : "Here's where you left off. ");
  const sections = [
    activeSection(snapshot, language),
    attentionSection(snapshot, language, false),
    openSection(snapshot, language, false),
    gitSection(snapshot, language),
    lastCommandSection(snapshot, language),
  ];
  return capSpoken(head + sections.join(' '), language);
}

/** "What is open right now" — editors and dirty flags only. */
export function formatOpenRightNow(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage = 'en',
): string {
  return capSpoken(openSection(snapshot, language, true), language);
}

/** "What needs attention" — errors, unsaved, uncommitted, ranked. */
export function formatNeedsAttention(
  snapshot: WhereWasISnapshot,
  language: WhereWasILanguage = 'en',
): string {
  return capSpoken(attentionSection(snapshot, language, true), language);
}

/**
 * Parse `git status --porcelain=v2 --branch` output into the git
 * part of the snapshot: branch head, ahead/behind from the
 * branch.ab header (absent without an upstream — left undefined,
 * not invented as zero), and the count of changed plus untracked
 * entries. Ignored entries never count. Pure and total: malformed
 * lines are skipped, never thrown on.
 */
export function parseGitStatusPorcelainV2(text: string): GitSnapshot {
  const git: GitSnapshot = { uncommitted: 0 };
  for (const line of text.split('\n')) {
    if (!line) {
      continue;
    }
    if (line.startsWith('# branch.head ')) {
      const head = line.slice('# branch.head '.length).trim();
      if (head && !head.startsWith('(')) {
        git.branch = clean(head, 80);
      }
      continue;
    }
    if (line.startsWith('# branch.ab ')) {
      const match = line.match(/\+(\d+)\s+-(\d+)/);
      if (match) {
        git.ahead = Number(match[1]);
        git.behind = Number(match[2]);
      }
      continue;
    }
    if (/^[12u?] /.test(line)) {
      git.uncommitted = (git.uncommitted ?? 0) + 1;
    }
  }
  return git;
}
