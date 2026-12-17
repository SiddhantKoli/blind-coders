/**
 * Session recap + undo history — pure TypeScript, no VS Code dependency.
 *
 * A blind user cannot glance at tabs, the terminal scrollback, or the
 * git panel to answer "what did I just do?". This module remembers, in
 * memory only, what happened since the extension activated: voice
 * commands run, files edited and saved, test runs started, commits
 * made, undo/redo actions, and the last thing spoken aloud. "What did
 * I do" / "session recap" speaks it back; "repeat that" re-speaks the
 * last announcement; "undo history" lists recent undo/redo actions.
 *
 * Nothing here is persisted: a reload starts a fresh session, which is
 * exactly what "this session" means in the spoken recap. Callers wire
 * the recording in (commands.ts for voice intents, extension.ts for
 * document changes and every spoken announcement, git.ts for commits
 * that actually landed); this module only stores and formats, so it is
 * unit-testable with plain node.
 */

/** One undo or redo the user performed by voice this session. */
export interface UndoEntry {
  kind: 'undo' | 'redo';
  /** Base name of the file it acted on, e.g. "auth.ts". */
  file: string;
  /** Where it landed, e.g. "line 4: return token;". */
  detail: string;
  at: number;
}

/** Immutable view of the session, for formatting and tests. */
export interface SessionSnapshot {
  startedAt: number;
  /** Total voice commands run (meta queries like recap excluded). */
  commandCount: number;
  /** Friendly labels of recent commands, oldest first. */
  recentCommands: string[];
  /** Distinct files edited, in first-edit order. */
  editedFiles: string[];
  /** Coalesced edit bursts (typing in one file counts once per burst). */
  editCount: number;
  /** Distinct files saved, in first-save order. */
  savedFiles: string[];
  /** Test runs started by voice (results are read separately). */
  testRunCount: number;
  /** Commit messages that actually landed, oldest first. */
  commits: string[];
  /** Undo/redo actions, oldest first. */
  undoEntries: UndoEntry[];
  /** Last announcement spoken aloud, if any. */
  lastAnnouncement?: string;
}

/** Typing fires a change event per keystroke; one burst counts once. */
const EDIT_COALESCE_MS = 30_000;
const MAX_RECENT_COMMANDS = 50;
const MAX_COMMITS = 20;
const MAX_UNDO_ENTRIES = 20;

/** Prompts are not announcements: "repeat that" must not echo them. */
function isPrompt(text: string): boolean {
  return /^listening\b/i.test(text);
}

export class SessionTracker {
  private startedAt: number;
  private commandCount = 0;
  private recentCommands: string[] = [];
  private editedFiles: string[] = [];
  private editCount = 0;
  private lastEditFile = '';
  private lastEditAt = 0;
  private savedFiles: string[] = [];
  private testRunCount = 0;
  private commits: string[] = [];
  private undoEntries: UndoEntry[] = [];
  private announcement: string | undefined;

  constructor(now: number = Date.now()) {
    this.startedAt = now;
  }

  /** Start over (tests, and a future "forget this session" if wanted). */
  reset(now: number = Date.now()): void {
    this.startedAt = now;
    this.commandCount = 0;
    this.recentCommands = [];
    this.editedFiles = [];
    this.editCount = 0;
    this.lastEditFile = '';
    this.lastEditAt = 0;
    this.savedFiles = [];
    this.testRunCount = 0;
    this.commits = [];
    this.undoEntries = [];
    this.announcement = undefined;
  }

  recordCommand(label: string): void {
    const trimmed = label.trim();
    if (!trimmed) {
      return;
    }
    this.commandCount += 1;
    this.recentCommands.push(trimmed);
    if (this.recentCommands.length > MAX_RECENT_COMMANDS) {
      this.recentCommands.splice(
        0,
        this.recentCommands.length - MAX_RECENT_COMMANDS,
      );
    }
  }

  recordFileEdited(file: string, now: number = Date.now()): void {
    const name = file.trim();
    if (!name) {
      return;
    }
    if (!this.editedFiles.includes(name)) {
      this.editedFiles.push(name);
    }
    // Same file, still typing: one burst, not one edit per keystroke.
    if (name !== this.lastEditFile || now - this.lastEditAt > EDIT_COALESCE_MS) {
      this.editCount += 1;
    }
    this.lastEditFile = name;
    this.lastEditAt = now;
  }

  recordFileSaved(file: string): void {
    const name = file.trim();
    if (name && !this.savedFiles.includes(name)) {
      this.savedFiles.push(name);
    }
  }

  recordTestRun(): void {
    this.testRunCount += 1;
  }

  recordCommit(message: string): void {
    const trimmed = message.trim();
    if (!trimmed) {
      return;
    }
    this.commits.push(trimmed);
    if (this.commits.length > MAX_COMMITS) {
      this.commits.splice(0, this.commits.length - MAX_COMMITS);
    }
  }

  recordUndoRedo(
    kind: 'undo' | 'redo',
    file: string,
    detail: string,
    now: number = Date.now(),
  ): void {
    this.undoEntries.push({ kind, file: file.trim(), detail: detail.trim(), at: now });
    if (this.undoEntries.length > MAX_UNDO_ENTRIES) {
      this.undoEntries.splice(0, this.undoEntries.length - MAX_UNDO_ENTRIES);
    }
  }

  /**
   * Remember the last thing spoken so "repeat that" can say it again.
   * Consecutive duplicates collapse (the voice path and the extension
   * both record the same utterance), and listening prompts are skipped.
   */
  recordAnnouncement(text: string): void {
    const trimmed = text.trim();
    if (!trimmed || isPrompt(trimmed) || trimmed === this.announcement) {
      return;
    }
    this.announcement = trimmed;
  }

  lastAnnouncement(): string | undefined {
    return this.announcement;
  }

  snapshot(): SessionSnapshot {
    return {
      startedAt: this.startedAt,
      commandCount: this.commandCount,
      recentCommands: [...this.recentCommands],
      editedFiles: [...this.editedFiles],
      editCount: this.editCount,
      savedFiles: [...this.savedFiles],
      testRunCount: this.testRunCount,
      commits: [...this.commits],
      undoEntries: this.undoEntries.map((entry) => ({ ...entry })),
      lastAnnouncement: this.announcement,
    };
  }
}

/** The one tracker for the running extension session. */
export const sessionTracker = new SessionTracker();

/** Friendly spoken label for a voice intent, for the recap list. */
export function commandLabel(intent: {
  type: string;
  [key: string]: unknown;
}): string {
  switch (intent.type) {
    case 'openFile':
      return `open file ${String(intent.name ?? '')}`.trim();
    case 'createFile':
      return `create file ${String(intent.name ?? '')}`.trim();
    case 'renameFile':
      return `rename file to ${String(intent.newName ?? '')}`.trim();
    case 'deleteFile':
      return `delete file ${String(intent.name ?? '')}`.trim();
    case 'goToLine':
      return `go to line ${String(intent.line ?? '')}`.trim();
    case 'goToSymbol':
      return `go to ${String(intent.name ?? '')}`.trim();
    case 'gitCommit':
      return `commit "${String(intent.message ?? '')}"`;
    case 'gitCheckout':
      return `switch to branch ${String(intent.branch ?? '')}`.trim();
    case 'dictate':
      return 'dictate text';
    case 'generateCode':
      return 'generate code';
    case 'runTests':
    case 'tddTestFunction':
    case 'tddRunAndFix':
      return 'run tests';
    case 'undoEdit':
      return 'undo';
    case 'redoEdit':
      return 'redo';
    default:
      // camelCase -> words: readSelection -> "read selection".
      return intent.type
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase();
  }
}

/** "a", "a and b", "a, b, and c" — with a cap and "and N more". */
function spokenList(items: string[], cap: number): string {
  const shown = items.slice(0, cap);
  const extra = items.length - shown.length;
  const parts = extra > 0 ? [...shown, `${extra} more`] : shown;
  if (parts.length <= 1) {
    return parts[0] ?? '';
  }
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function sessionLength(startedAt: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - startedAt) / 60_000);
  if (minutes < 1) {
    return 'just started';
  }
  if (minutes < 60) {
    return `${minutes} ${plural(minutes, 'minute', 'minutes')} in`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hourPart = `${hours} ${plural(hours, 'hour', 'hours')}`;
  return rest === 0
    ? `${hourPart} in`
    : `${hourPart} ${rest} ${plural(rest, 'minute', 'minutes')} in`;
}

/**
 * The spoken session recap: commands, files edited/saved, test runs,
 * commits, and undo/redo — only the parts that actually happened, so a
 * quiet session gets a short honest answer, not a list of zeroes.
 */
export function formatSessionRecap(
  snapshot: SessionSnapshot,
  now: number = Date.now(),
): string {
  const parts: string[] = [];
  if (snapshot.commandCount > 0) {
    const recent = snapshot.recentCommands.slice(-4);
    parts.push(
      `You ran ${snapshot.commandCount} ${plural(snapshot.commandCount, 'command', 'commands')}` +
        (recent.length > 0
          ? `; the last ${recent.length === 1 ? 'one was' : 'few were'} ${spokenList(recent, 4)}`
          : '') +
        '.',
    );
  }
  if (snapshot.editedFiles.length > 0) {
    parts.push(
      `You edited ${snapshot.editedFiles.length} ${plural(snapshot.editedFiles.length, 'file', 'files')}: ${spokenList(snapshot.editedFiles, 5)}.`,
    );
  }
  if (snapshot.savedFiles.length > 0) {
    parts.push(`Saved ${spokenList(snapshot.savedFiles, 3)}.`);
  }
  if (snapshot.testRunCount > 0) {
    parts.push(
      `You started tests ${snapshot.testRunCount} ${plural(snapshot.testRunCount, 'time', 'times')}.`,
    );
  }
  if (snapshot.commits.length > 0) {
    const quoted = snapshot.commits.slice(-3).map((message) => `"${message}"`);
    parts.push(
      `You made ${snapshot.commits.length} ${plural(snapshot.commits.length, 'commit', 'commits')}: ${spokenList(quoted, 3)}.`,
    );
  }
  const undos = snapshot.undoEntries.filter((e) => e.kind === 'undo').length;
  const redos = snapshot.undoEntries.filter((e) => e.kind === 'redo').length;
  if (undos > 0 || redos > 0) {
    const bits: string[] = [];
    if (undos > 0) {
      bits.push(`undid ${undos} ${plural(undos, 'change', 'changes')}`);
    }
    if (redos > 0) {
      bits.push(`redid ${redos} ${plural(redos, 'change', 'changes')}`);
    }
    parts.push(`You ${bits.join(' and ')}. Say undo history for details.`);
  }
  if (parts.length === 0) {
    return (
      'Session recap: nothing yet this session — no commands, edits, ' +
      'tests, or commits recorded. Try saying open file, or run tests.'
    );
  }
  return `Session recap, ${sessionLength(snapshot.startedAt, now)}. ${parts.join(' ')}`;
}

/**
 * The spoken undo history: recent undo/redo actions, most recent
 * first, plus where recent edits were (the files "undo" can act on).
 */
export function formatUndoHistory(snapshot: SessionSnapshot): string {
  if (snapshot.undoEntries.length === 0) {
    const hint =
      snapshot.editedFiles.length > 0
        ? ` Recent edits were in ${spokenList(snapshot.editedFiles.slice(-3), 3)}.`
        : '';
    return (
      'No undo or redo yet this session. Say undo to undo the last ' +
      `edit in the current file, or redo to bring it back.${hint}`
    );
  }
  const recent = [...snapshot.undoEntries]
    .slice(-5)
    .reverse()
    .map(
      (entry) =>
        `${entry.kind === 'undo' ? 'undid' : 'redid'} a change in ${entry.file}` +
        (entry.detail ? `, ${entry.detail}` : ''),
    );
  return `Undo history this session, most recent first: ${recent.join('; ')}.`;
}
