/**
 * Tasks and scripts by voice (loop 10, FEATURE U) — list every
 * task and script, run one by name, build, and stop a running
 * task, all spoken, without opening tasks.json or package.json.
 *
 * Safety model (matching lives in taskVoicePure.ts):
 * - A name matching exactly one known task or script runs it; the
 *   workspace itself declares what that command is.
 * - A name matching several entries runs none; candidates are
 *   read back.
 * - An unknown name never invents a shell command. One close
 *   entry ("biuld" for "build") becomes a read-back proposal and
 *   nothing runs until a spoken yes; with no close entry the
 *   answer is an honest "no such task" and how to list them.
 * - "Build" runs the default/only build task or a build script.
 *   With neither, the old blind `npm run build` fallback is now
 *   a proposal that needs a yes, with the exact command read
 *   back. Several build tasks with no default run none.
 * - A script run by name is executed as a shell task built from
 *   a validated script name and the project's detected manager,
 *   re-checked by the terminal safety classifier. An unsupported
 *   manager (bun) is refused rather than driven with npm.
 * - "Stop task" terminates a running execution: the only one, or
 *   the named one. Several running with no name, or an ambiguous
 *   name, stops none and reads the running list back.
 * - A task already running is not started twice.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  buildScriptCommand,
  formatCandidates,
  formatTaskList,
  isTaskConfirmExpired,
  matchTask,
  normalizeSpokenTaskName,
  pickBuildEntry,
  taskNameKey,
} from './taskVoicePure';
import type { TaskEntry, TaskGroupKind } from './taskVoicePure';
import {
  detectPackageManager,
  parsePackageJson,
} from './packageVoicePure';
import type { PackageManager } from './packageVoicePure';
import { classifyTerminalCommand } from './terminalVoicePure';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';

type PendingRun =
  | {
      kind: 'entry';
      spokenName: string;
      entryName: string;
      entryKind: 'task' | 'script';
      proposedAt: number;
    }
  | { kind: 'buildFallback'; command: string; proposedAt: number };

let pending: PendingRun | undefined;

/** Drop any pending run proposal (deactivation, tests). */
export function clearPendingRunTask(): void {
  pending = undefined;
  clearPendingConfirm('runTask');
}

interface LoadedTasks {
  /** Tasks plus scripts no task already covers, for matching. */
  entries: TaskEntry[];
  taskEntries: TaskEntry[];
  scriptEntries: TaskEntry[];
  taskByEntry: Map<TaskEntry, vscode.Task>;
  manager?: PackageManager;
  detectedManager?: string;
  hasPackageJson: boolean;
}

/** The workspace folder scripts act on (active file's, else first). */
function workspaceRoot(): vscode.WorkspaceFolder | undefined {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return undefined;
  }
  const active = vscode.window.activeTextEditor?.document.uri;
  if (active && active.scheme === 'file') {
    const containing = folders.find(
      (folder) =>
        active.fsPath === folder.uri.fsPath ||
        active.fsPath.startsWith(`${folder.uri.fsPath}/`) ||
        active.fsPath.startsWith(`${folder.uri.fsPath}\\`),
    );
    if (containing) {
      return containing;
    }
  }
  return folders[0];
}

function groupKind(task: vscode.Task): TaskGroupKind {
  const group = task.group;
  if (group === vscode.TaskGroup.Build) {
    return 'build';
  }
  if (group === vscode.TaskGroup.Test) {
    return 'test';
  }
  if (group === vscode.TaskGroup.Clean) {
    return 'clean';
  }
  if (group === vscode.TaskGroup.Rebuild) {
    return 'rebuild';
  }
  return 'other';
}

const LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
];

/**
 * Every entry voice can run right now: VS Code tasks (with group,
 * default and running state) plus package.json scripts, deduped
 * so a script VS Code already surfaces as a task is listed once.
 * A missing or unparseable package.json simply means no scripts —
 * tasks still list and run.
 */
async function loadTasks(): Promise<LoadedTasks> {
  let tasks: vscode.Task[] = [];
  try {
    tasks = await vscode.tasks.fetchTasks();
  } catch {
    tasks = [];
  }
  const runningNames = new Set(
    (vscode.tasks.taskExecutions ?? []).map(
      (execution) => execution.task.name,
    ),
  );
  const taskByEntry = new Map<TaskEntry, vscode.Task>();
  const taskEntries: TaskEntry[] = tasks.map((task) => {
    const entry: TaskEntry = {
      name: task.name,
      kind: 'task',
      source: task.source,
      group: groupKind(task),
      isDefault: Boolean(task.group?.isDefault),
      running: runningNames.has(task.name),
    };
    taskByEntry.set(entry, task);
    return entry;
  });

  let scriptEntries: TaskEntry[] = [];
  let manager: PackageManager | undefined;
  let detectedManager: string | undefined;
  let hasPackageJson = false;
  const root = workspaceRoot();
  if (root) {
    try {
      const uri = vscode.Uri.joinPath(root.uri, 'package.json');
      await vscode.workspace.fs.stat(uri);
      const bytes = await vscode.workspace.fs.readFile(uri);
      const info = parsePackageJson(
        new TextDecoder().decode(bytes).slice(0, 1_000_000),
      );
      if (info) {
        hasPackageJson = true;
        const lockfiles: string[] = [];
        await Promise.all(
          LOCKFILES.map(async (name) => {
            try {
              await vscode.workspace.fs.stat(
                vscode.Uri.joinPath(root.uri, name),
              );
              lockfiles.push(name);
            } catch {
              // Not present; detection falls through.
            }
          }),
        );
        const detection = detectPackageManager(info, lockfiles);
        manager = detection.manager;
        detectedManager = detection.detected;
        const covered = new Set(
          taskEntries.map((entry) => taskNameKey(entry.name)),
        );
        scriptEntries = info.scripts
          .filter((script) => !covered.has(taskNameKey(script.name)))
          .map((script) => ({
            name: script.name,
            kind: 'script' as const,
            command: script.version,
            running: runningNames.has(script.name),
          }));
      }
    } catch {
      // No package.json: no scripts, tasks still work.
    }
  }
  return {
    entries: [...taskEntries, ...scriptEntries],
    taskEntries,
    scriptEntries,
    taskByEntry,
    manager,
    detectedManager,
    hasPackageJson,
  };
}

/** Run one known entry, announcing exactly what started. */
async function executeEntry(
  entry: TaskEntry,
  loaded: LoadedTasks,
  speak: SpeakFn,
): Promise<void> {
  if (entry.running) {
    await speak(
      `The ${entry.name} ${entry.kind} is already running, so I did not start it again. ` +
        `Say "stop task ${entry.name}" to stop it first.`,
    );
    return;
  }
  try {
    if (entry.kind === 'task') {
      const task = loaded.taskByEntry.get(entry);
      if (!task) {
        await speak(
          `I could not find the ${entry.name} task any more. Nothing ran. Say "list tasks" to hear what exists now.`,
        );
        return;
      }
      await vscode.tasks.executeTask(task);
      const group =
        entry.group && entry.group !== 'other'
          ? ` (${entry.group} group)`
          : '';
      await speak(
        `Started task ${entry.name}${group}. Say "stop task ${entry.name}" to stop it.`,
      );
      return;
    }
    if (!loaded.manager) {
      await speak(
        `This project uses ${loaded.detectedManager ?? 'an unsupported package manager'}, which I cannot drive by voice yet, ` +
          `so I will not run the ${entry.name} script with a guessed manager. Use the typed terminal for it.`,
      );
      return;
    }
    const command = buildScriptCommand(loaded.manager, entry.name);
    if (!command || classifyTerminalCommand(command).level === 'blocked') {
      await speak(
        `I will not run the ${entry.name} script by voice: its name is not safe to type into a shell. Nothing ran.`,
      );
      return;
    }
    const shellTask = new vscode.Task(
      { type: 'shell' },
      vscode.TaskScope.Workspace,
      entry.name,
      'blind-coders',
      new vscode.ShellExecution(command),
    );
    await vscode.tasks.executeTask(shellTask);
    await speak(
      `Started script ${entry.name}: ${command}. Say "stop task ${entry.name}" to stop it.`,
    );
  } catch {
    await speak(
      `I could not start the ${entry.name} ${entry.kind}. Nothing may have run; say "list tasks" to check what is running.`,
    );
  }
}

/** "list tasks" — tasks and scripts together, running marked. */
export async function listTasks(speak: SpeakFn): Promise<void> {
  const loaded = await loadTasks();
  await speak(formatTaskList(loaded.taskEntries, loaded.scriptEntries));
}

/**
 * "run task lint" / "run the dev script" — a known name runs, an
 * ambiguous name runs none, an unknown name is only a proposal
 * of the closest known entry, confirmed by a spoken yes.
 */
export async function runNamedTask(
  rawName: string,
  kind: 'task' | 'script' | undefined,
  speak: SpeakFn,
): Promise<void> {
  const name = normalizeSpokenTaskName(rawName);
  const loaded = await loadTasks();
  if (loaded.entries.length === 0) {
    clearPendingRunTask();
    await speak(
      'No tasks or scripts are defined in this workspace, so there is nothing to run. ' +
        'Add a task in .vscode/tasks.json or a script in package.json first.',
    );
    return;
  }
  // An explicit "script"/"task" prefers that pool, but a name that
  // only exists in the other pool still runs — VS Code surfaces
  // many scripts as tasks and the user should not have to know.
  let match = kind
    ? matchTask(
        loaded.entries.filter((entry) => entry.kind === kind),
        name,
      )
    : matchTask(loaded.entries, name);
  if (match.status === 'unknown' && kind) {
    const anywhere = matchTask(loaded.entries, name);
    if (anywhere.status !== 'unknown') {
      match = anywhere;
    }
  }
  if (match.status === 'exact' || match.status === 'unique') {
    clearPendingRunTask();
    await executeEntry(match.entry, loaded, speak);
    return;
  }
  if (match.status === 'ambiguous') {
    clearPendingRunTask();
    await speak(
      `"${name}" matches more than one ${kind ?? 'task'}: ${formatCandidates(match.candidates)}. ` +
        'Nothing ran. Say the full name, like "run task" plus one of those.',
    );
    return;
  }
  if (match.status === 'unknown' && match.suggestion) {
    pending = {
      kind: 'entry',
      spokenName: name,
      entryName: match.suggestion.name,
      entryKind: match.suggestion.kind,
      proposedAt: Date.now(),
    };
    setPendingConfirm('runTask');
    await speak(
      `There is no ${kind ?? 'task'} called "${name}". The closest is the ${match.suggestion.name} ${match.suggestion.kind}. ` +
        `Say yes to run ${match.suggestion.name}, or no to cancel. Nothing has run yet.`,
    );
    return;
  }
  clearPendingRunTask();
  await speak(
    `There is no ${kind ?? 'task'} called "${name}", and nothing close to it. Nothing ran. ` +
      `Say "list tasks" to hear the ${loaded.entries.length} that exist.`,
  );
}

/**
 * "build" — the default/only build task or a build script runs;
 * several build tasks run none; no build entry at all proposes
 * the manager's build command for confirmation instead of the
 * old blind fallback.
 */
export async function runBuildTask(speak: SpeakFn): Promise<void> {
  const loaded = await loadTasks();
  const pick = pickBuildEntry(loaded.entries);
  if (pick.entry) {
    clearPendingRunTask();
    await executeEntry(pick.entry, loaded, speak);
    return;
  }
  if (pick.candidates) {
    clearPendingRunTask();
    await speak(
      `There are several build tasks and no default: ${formatCandidates(pick.candidates)}. ` +
        'Nothing ran. Say "run task" plus one of those names.',
    );
    return;
  }
  if (loaded.hasPackageJson && !loaded.manager) {
    clearPendingRunTask();
    await speak(
      `No build task or build script is defined, and this project uses ${loaded.detectedManager ?? 'an unsupported package manager'}, ` +
        'which I cannot drive by voice yet. Nothing ran. Use the typed terminal to build.',
    );
    return;
  }
  const command = buildScriptCommand(loaded.manager ?? 'npm', 'build');
  if (!command || classifyTerminalCommand(command).level === 'blocked') {
    clearPendingRunTask();
    await speak('I could not work out a safe build command. Nothing ran.');
    return;
  }
  pending = { kind: 'buildFallback', command, proposedAt: Date.now() };
  setPendingConfirm('runTask');
  await speak(
    `No build task or build script is defined in this workspace. I can try ${command}, ` +
      'but it may fail if there is no build script. ' +
      `Say yes to run ${command}, or no to cancel. Nothing has run yet.`,
  );
}

/** Spoken yes to a proposed run — re-check it still exists, then run. */
export async function confirmRunTask(speak: SpeakFn): Promise<void> {
  if (!pending) {
    await speak(
      'There is no task run waiting for confirmation. Say "run task" plus a name first.',
    );
    return;
  }
  const proposal = pending;
  clearPendingRunTask();
  if (isTaskConfirmExpired(proposal.proposedAt, Date.now())) {
    await speak(
      'That task proposal expired, so nothing ran. Say the command again if you still want it.',
    );
    return;
  }
  if (proposal.kind === 'buildFallback') {
    if (classifyTerminalCommand(proposal.command).level === 'blocked') {
      await speak(
        `I will not run ${proposal.command} by voice. Nothing ran.`,
      );
      return;
    }
    try {
      const shellTask = new vscode.Task(
        { type: 'shell' },
        vscode.TaskScope.Workspace,
        'build',
        'blind-coders',
        new vscode.ShellExecution(proposal.command),
      );
      await vscode.tasks.executeTask(shellTask);
      await speak(
        `Running ${proposal.command}. Say "stop task build" to stop it.`,
      );
    } catch {
      await speak(`I could not start ${proposal.command}. Nothing may have run.`);
    }
    return;
  }
  // The proposed entry must still exist under the same name; a
  // workspace that changed since the proposal gets a fresh answer,
  // never a stale command.
  const loaded = await loadTasks();
  const match = matchTask(loaded.entries, proposal.entryName);
  if (
    (match.status !== 'exact' && match.status !== 'unique') ||
    match.entry.name !== proposal.entryName
  ) {
    await speak(
      `The ${proposal.entryName} ${proposal.entryKind} is not defined any more, so nothing ran. Say "list tasks" to hear what exists now.`,
    );
    return;
  }
  await executeEntry(match.entry, loaded, speak);
}

/** Spoken no to a proposed run. */
export async function cancelRunTask(speak: SpeakFn): Promise<void> {
  if (!pending) {
    await speak('There is no task run waiting to cancel.');
    return;
  }
  const what =
    pending.kind === 'buildFallback' ? pending.command : pending.entryName;
  clearPendingRunTask();
  await speak(`Cancelled. ${what} was not run.`);
}

/**
 * "stop task" / "stop the build task" — terminate a running
 * execution. Ambiguity stops none; an unknown name stops none
 * and names the closest running task to say instead.
 */
export async function stopTask(
  rawName: string | undefined,
  speak: SpeakFn,
): Promise<void> {
  const executions = vscode.tasks.taskExecutions ?? [];
  if (executions.length === 0) {
    await speak(
      'No task is running, so there is nothing to stop. Say "list tasks" to hear what you can run.',
    );
    return;
  }
  const runningEntries: TaskEntry[] = executions.map((execution) => ({
    name: execution.task.name,
    kind: 'task',
    running: true,
  }));
  const terminateNamed = async (name: string): Promise<void> => {
    const targets = executions.filter(
      (execution) => execution.task.name === name,
    );
    for (const target of targets) {
      target.terminate();
    }
    await speak(
      targets.length > 1
        ? `Stopped ${targets.length} running ${name} tasks.`
        : `Stopped task ${name}.`,
    );
  };
  if (!rawName) {
    const distinct = [...new Set(runningEntries.map((entry) => entry.name))];
    if (distinct.length === 1) {
      await terminateNamed(distinct[0]);
      return;
    }
    await speak(
      `${executions.length} tasks are running: ${formatCandidates(runningEntries)}. ` +
        'I stopped none of them. Say "stop task" plus a name.',
    );
    return;
  }
  const name = normalizeSpokenTaskName(rawName);
  const match = matchTask(runningEntries, name);
  if (match.status === 'exact' || match.status === 'unique') {
    await terminateNamed(match.entry.name);
    return;
  }
  if (match.status === 'ambiguous') {
    await speak(
      `"${name}" matches more than one running task: ${formatCandidates(match.candidates)}. ` +
        'I stopped none of them. Say the full name.',
    );
    return;
  }
  const suggestion =
    match.status === 'unknown' ? match.suggestion : undefined;
  const closest = suggestion
    ? ` The closest running task is ${suggestion.name}; say "stop task ${suggestion.name}" if that is the one.`
    : '';
  await speak(
    `No running task is called "${name}", so I stopped nothing.${closest} ` +
      `Running now: ${formatCandidates(runningEntries)}.`,
  );
}
