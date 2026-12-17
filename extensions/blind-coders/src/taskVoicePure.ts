/**
 * Tasks and scripts by voice — pure TypeScript, no VS Code
 * dependency, unit-testable with plain node (see
 * src/test/taskVoice.test.ts). taskVoiceHandlers.ts owns the
 * vscode.tasks wiring and the package.json read.
 *
 * "List tasks", "run task lint", "run the dev script", "build" and
 * "stop task" all need the same decisions made without touching
 * the editor: which entries exist, which one a spoken name means,
 * and what happens when it means none of them.
 *
 * Safety model — running a task executes a workspace-defined
 * command, so voice is deliberately narrow:
 * - A name that matches exactly one known task or script runs it.
 *   The user named a thing the workspace itself declares.
 * - A name that matches several entries runs none of them; the
 *   candidates are read back so the user can be more specific.
 * - An unknown name never invents a shell command. When one entry
 *   is close ("biuld" heard for "build") it is only a proposal:
 *   the handler reads it back and nothing runs until a spoken yes.
 *   With no close entry, the answer is an honest "no such task"
 *   plus how to list what does exist.
 * - "Build" with no build task and no build script is unknown in
 *   the same way: the old blind `npm run build` fallback becomes a
 *   read-back proposal that needs a yes, never a silent guess.
 * - A script run by name is built from a validated script name
 *   only (`npm run <name>` for the detected manager); a name with
 *   shell characters in it is refused, not quoted and hoped.
 */

export type TaskGroupKind = 'build' | 'test' | 'clean' | 'rebuild' | 'other';

export interface TaskEntry {
  name: string;
  /** 'task' = a VS Code task, 'script' = a package.json script. */
  kind: 'task' | 'script';
  /** Task source ("npm", "Workspace", an extension id), when known. */
  source?: string;
  group?: TaskGroupKind;
  /** True for the workspace's default task of its group. */
  isDefault?: boolean;
  /** What a script runs, from package.json. */
  command?: string;
  /** A task execution with this name is running right now. */
  running?: boolean;
}

/** How long an unknown-name proposal stays answerable by "yes". */
export const TASK_CONFIRM_TTL_MS = 120_000;

export function isTaskConfirmExpired(proposedAt: number, now: number): boolean {
  return now - proposedAt > TASK_CONFIRM_TTL_MS;
}

/** Most entries one spoken list names before summarising the rest. */
export const MAX_SPOKEN_TASKS = 10;

/**
 * Turn a spoken task name into its written form: "compile dash
 * watch" is "compile-watch", "build colon prod" is "build:prod",
 * "the lint task" is "lint". Anything else is lowercased and left
 * for matchTask to judge against the real names.
 */
export function normalizeSpokenTaskName(raw: string): string {
  let name = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  name = name.replace(/^["']|["']$/g, '').trim();
  name = name.replace(/^the\s+/, '');
  name = name
    .replace(/\s+dash\s+/g, '-')
    .replace(/\s+colon\s+/g, ':')
    .replace(/\s+slash\s+/g, '/')
    .replace(/\s+dot\s+/g, '.')
    .replace(/\s+underscore\s+/g, '_');
  // A trailing "task"/"script" is scaffolding ("the lint task"),
  // unless it is the whole name.
  name = name.replace(/\s+(?:task|script)$/, '');
  return name.trim();
}

/** Comparison key: letters and digits only, so punctuation a
 *  transcript cannot carry ("build:prod" heard as "build prod")
 *  never decides a match by itself. */
export function taskNameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Keys one entry answers to: its full name, and the part after a
 * source prefix ("npm: build" also answers to "build").
 */
function entryKeys(entry: TaskEntry): string[] {
  const keys = new Set<string>([taskNameKey(entry.name)]);
  const colon = entry.name.lastIndexOf(':');
  if (colon >= 0) {
    keys.add(taskNameKey(entry.name.slice(colon + 1)));
  }
  return [...keys].filter(Boolean);
}

export type TaskMatch =
  | { status: 'exact' | 'unique'; entry: TaskEntry }
  | { status: 'ambiguous'; candidates: TaskEntry[] }
  | { status: 'unknown'; suggestion?: TaskEntry };

function preferTask(entries: TaskEntry[]): TaskEntry[] {
  // A task and a script with the same name are one thing to run:
  // the task (VS Code already knows how to run the script).
  const tasks = entries.filter((entry) => entry.kind === 'task');
  return tasks.length > 0 ? tasks : entries;
}

function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  let prev = Array.from({ length: cols }, (_, j) => j);
  for (let i = 1; i < rows; i++) {
    const curr = [i];
    for (let j = 1; j < cols; j++) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = curr;
  }
  return prev[cols - 1];
}

/**
 * Which entry a spoken name means. Exact (by comparison key) wins;
 * a unique partial match ("lint" for "lint:fix" when nothing else
 * contains it) is unique; several partials are ambiguous and run
 * nothing; no match is unknown, with the single closest entry as
 * a suggestion only when it is close enough to be a mishearing
 * and clearly closer than every other entry.
 */
export function matchTask(entries: TaskEntry[], spoken: string): TaskMatch {
  const key = taskNameKey(normalizeSpokenTaskName(spoken));
  if (!key || entries.length === 0) {
    return { status: 'unknown' };
  }
  const exact = preferTask(
    entries.filter((entry) => entryKeys(entry).includes(key)),
  );
  if (exact.length === 1) {
    return { status: 'exact', entry: exact[0] };
  }
  if (exact.length > 1) {
    return { status: 'ambiguous', candidates: exact };
  }
  const partial = preferTask(
    entries.filter((entry) =>
      entryKeys(entry).some(
        (candidate) => candidate.startsWith(key) || candidate.includes(key),
      ),
    ),
  );
  if (partial.length === 1) {
    return { status: 'unique', entry: partial[0] };
  }
  if (partial.length > 1) {
    return { status: 'ambiguous', candidates: partial };
  }
  // Unknown: one close suggestion, or none. The threshold scales
  // with length so "dev" never "suggests" an unrelated short name,
  // and a tie for closest suggests nothing — guessing between two
  // equally close commands is how the wrong thing runs.
  // A transposition ("biuld") is two edits, so names of four or
  // more letters allow two; shorter names allow only one.
  const limit =
    key.length <= 3 ? 1 : Math.max(2, Math.floor(key.length / 3));
  let best: TaskEntry | undefined;
  let bestDistance = Infinity;
  let tied = false;
  for (const entry of entries) {
    const distance = Math.min(
      ...entryKeys(entry).map((candidate) => editDistance(key, candidate)),
    );
    if (distance < bestDistance) {
      best = entry;
      bestDistance = distance;
      tied = false;
    } else if (distance === bestDistance && best && entry.name !== best.name) {
      tied = true;
    }
  }
  if (best && !tied && bestDistance <= limit) {
    return { status: 'unknown', suggestion: best };
  }
  return { status: 'unknown' };
}

export interface BuildPick {
  entry?: TaskEntry;
  /** Several build entries and no default: run none, read these. */
  candidates?: TaskEntry[];
}

/**
 * What "build" means here: the default build-group task, else the
 * only build-group task, else an entry actually named "build"
 * (task before script). Several build-group tasks with no default
 * are ambiguous. No build entry at all returns neither — the
 * handler proposes the npm fallback for confirmation instead of
 * running it blind.
 */
export function pickBuildEntry(entries: TaskEntry[]): BuildPick {
  const buildGroup = entries.filter(
    (entry) => entry.kind === 'task' && entry.group === 'build',
  );
  const defaults = buildGroup.filter((entry) => entry.isDefault);
  if (defaults.length === 1) {
    return { entry: defaults[0] };
  }
  if (buildGroup.length === 1) {
    return { entry: buildGroup[0] };
  }
  if (buildGroup.length > 1) {
    return { candidates: buildGroup };
  }
  const named = matchTask(entries, 'build');
  if (named.status === 'exact') {
    return { entry: named.entry };
  }
  if (named.status === 'ambiguous') {
    return { candidates: named.candidates };
  }
  return {};
}

const SCRIPT_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_./-]*$/;

/** A script name safe to put in a constructed run command. */
export function isSafeScriptName(name: string): boolean {
  return (
    name.length <= 100 &&
    SCRIPT_NAME_PATTERN.test(name) &&
    !name.includes('..')
  );
}

/**
 * The exact command that runs one declared script with the
 * project's manager, or undefined for a name that must not be
 * typed into a shell by voice.
 */
export function buildScriptCommand(
  manager: 'npm' | 'yarn' | 'pnpm',
  scriptName: string,
): string | undefined {
  if (!isSafeScriptName(scriptName)) {
    return undefined;
  }
  return `${manager} run ${scriptName}`;
}

function spokenEntry(entry: TaskEntry): string {
  const notes: string[] = [];
  if (entry.running) {
    notes.push('running now');
  }
  if (entry.group && entry.group !== 'other') {
    notes.push(`${entry.group} group`);
  }
  if (entry.isDefault) {
    notes.push('default');
  }
  if (entry.kind === 'script' && entry.command) {
    const command =
      entry.command.length > 60
        ? `${entry.command.slice(0, 60)}…`
        : entry.command;
    notes.push(`runs ${command}`);
  }
  return notes.length > 0
    ? `${entry.name} (${notes.join(', ')})`
    : entry.name;
}

function spokenList(entries: TaskEntry[]): string {
  const shown = entries.slice(0, MAX_SPOKEN_TASKS).map(spokenEntry);
  const rest = entries.length - shown.length;
  if (rest > 0) {
    shown.push(`and ${rest} more`);
  }
  return shown.join('. ');
}

/**
 * "List tasks" — VS Code tasks and package.json scripts together,
 * counts first, running ones marked, long lists capped. Scripts a
 * task already covers are the caller's to dedupe before this.
 */
export function formatTaskList(
  tasks: TaskEntry[],
  scripts: TaskEntry[],
): string {
  if (tasks.length === 0 && scripts.length === 0) {
    return (
      'No tasks or scripts are defined in this workspace. ' +
      'Add a task in .vscode/tasks.json or a script in package.json, then ask again.'
    );
  }
  const parts: string[] = [];
  if (tasks.length > 0) {
    const noun = tasks.length === 1 ? 'task' : 'tasks';
    parts.push(`${tasks.length} ${noun}: ${spokenList(tasks)}.`);
  } else {
    parts.push('No VS Code tasks are defined.');
  }
  if (scripts.length > 0) {
    const noun = scripts.length === 1 ? 'script' : 'scripts';
    parts.push(`${scripts.length} ${noun}: ${spokenList(scripts)}.`);
  }
  parts.push(
    'Say "run task" or "run script" plus a name to run one, "build" for the build, or "stop task" to stop a running one.',
  );
  return parts.join(' ');
}

/** Candidate names for an ambiguous match, spoken. */
export function formatCandidates(candidates: TaskEntry[]): string {
  const names = candidates
    .slice(0, MAX_SPOKEN_TASKS)
    .map((entry) => entry.name);
  const rest = candidates.length - names.length;
  if (rest > 0) {
    names.push(`and ${rest} more`);
  }
  return names.join(', ');
}
