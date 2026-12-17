/**
 * Packages by voice (loop 7, FEATURE N) — list dependencies and
 * scripts, install one package, and check for outdated packages,
 * all spoken, without opening package.json.
 *
 * Safety model (validation lives in packageVoicePure.ts):
 * - Listing and the outdated check only read. The outdated check
 *   runs the manager's own report command with a fixed argument
 *   list (never spoken input) and speaks the parsed result; it
 *   updates nothing.
 * - Installing runs arbitrary registry code, so a spoken install is
 *   only a proposal: the name is checked against the denylist
 *   (URLs, git/file specs, flags, global installs, the package
 *   managers themselves — refused outright, no yes can run them),
 *   then the exact command for the detected manager is read back
 *   and nothing is typed into the terminal until a spoken yes.
 *   The proposal expires, a new proposal replaces the old, and at
 *   confirm time the spec is re-validated and the command is
 *   re-classified by the terminal safety classifier as a second
 *   check.
 * - The manager comes from the project's `packageManager` field or
 *   its lockfile; with neither, npm is used and the proposal says
 *   so. An unsupported manager (bun) is refused honestly rather
 *   than driven with npm, which would corrupt its lockfile.
 */

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import type { SpeakFn } from './commands';
import {
  buildInstallCommand,
  detectPackageManager,
  findDeclaredPackage,
  formatDependencies,
  formatOutdated,
  formatScripts,
  isPackageInstallConfirmExpired,
  outdatedArgs,
  outdatedCommand,
  parseOutdatedOutput,
  parsePackageJson,
  validateInstallSpec,
} from './packageVoicePure';
import type {
  DependencyKind,
  PackageInfo,
  PackageManager,
  PackageManagerDetection,
} from './packageVoicePure';
import { classifyTerminalCommand } from './terminalVoicePure';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';

/** Runs the outdated report; tests supply a fake instead of a CLI. */
export type OutdatedRunner = (
  manager: PackageManager,
  cwd: string,
) => Promise<{ stdout: string; exitCode: number }>;

export interface PackageVoiceDeps {
  runOutdated?: OutdatedRunner;
}

interface PendingInstall {
  spec: string;
  name: string;
  dev: boolean;
  manager: PackageManager;
  command: string;
  proposedAt: number;
}

let pending: PendingInstall | undefined;

/** Drop any pending install proposal (deactivation, tests). */
export function clearPendingPackageInstall(): void {
  pending = undefined;
  clearPendingConfirm('packageInstall');
}

/** The workspace folder package commands act on (active file's, else first). */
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

const LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
];

type ProjectLoad =
  | {
      ok: true;
      root: vscode.WorkspaceFolder;
      info: PackageInfo;
      detection: PackageManagerDetection;
    }
  | { ok: false; spoken: string };

const NO_WORKSPACE =
  'No project folder is open. Open a folder first, then ask me about its packages.';

/** Read package.json + lockfiles at the workspace root, or say why not. */
async function loadProject(): Promise<ProjectLoad> {
  const root = workspaceRoot();
  if (!root) {
    return { ok: false, spoken: NO_WORKSPACE };
  }
  const packageJsonUri = vscode.Uri.joinPath(root.uri, 'package.json');
  let text: string;
  try {
    // Stat first: a missing package.json must be reported as missing,
    // never read as an empty project.
    await vscode.workspace.fs.stat(packageJsonUri);
    const bytes = await vscode.workspace.fs.readFile(packageJsonUri);
    text = new TextDecoder().decode(bytes).slice(0, 1_000_000);
  } catch {
    return {
      ok: false,
      spoken:
        'There is no package.json in this project folder, so there are no packages or scripts to read. ' +
        'Open a JavaScript or TypeScript project, or create package.json first.',
    };
  }
  const info = parsePackageJson(text);
  if (!info) {
    return {
      ok: false,
      spoken:
        'I could not parse package.json — it is not valid JSON. ' +
        'Fix it first; nothing was changed.',
    };
  }
  const lockfiles: string[] = [];
  await Promise.all(
    LOCKFILES.map(async (name) => {
      try {
        await vscode.workspace.fs.stat(vscode.Uri.joinPath(root.uri, name));
        lockfiles.push(name);
      } catch {
        // Not present; detection falls through to the next signal.
      }
    }),
  );
  return { ok: true, root, info, detection: detectPackageManager(info, lockfiles) };
}

/** "list dependencies" / "list dev dependencies" — spoken, capped. */
export async function listDependencies(
  kind: DependencyKind,
  speak: SpeakFn,
): Promise<void> {
  const project = await loadProject();
  if (!project.ok) {
    await speak(project.spoken);
    return;
  }
  await speak(formatDependencies(project.info, kind));
}

/** "list scripts" — names and what each runs, spoken, capped. */
export async function listPackageScripts(speak: SpeakFn): Promise<void> {
  const project = await loadProject();
  if (!project.ok) {
    await speak(project.spoken);
    return;
  }
  await speak(formatScripts(project.info));
}

/**
 * "install package lodash" — validate, then propose. Nothing is
 * typed into the terminal here; the exact command is read back and
 * a spoken yes (confirmInstallPackage) is what runs it.
 */
export async function proposeInstallPackage(
  rawName: string,
  dev: boolean,
  speak: SpeakFn,
): Promise<void> {
  const verdict = validateInstallSpec(rawName);
  if (!verdict.ok) {
    clearPendingPackageInstall();
    await speak(
      `I will not install that by voice: ${verdict.reason}. Nothing was typed into the terminal.`,
    );
    return;
  }
  const project = await loadProject();
  if (!project.ok) {
    clearPendingPackageInstall();
    await speak(project.spoken);
    return;
  }
  const { manager, detected, source } = project.detection;
  if (!manager) {
    clearPendingPackageInstall();
    await speak(
      `This project uses ${detected ?? 'an unsupported package manager'}, which I cannot drive by voice yet. ` +
        'I will not guess with npm and risk its lockfile. Use the typed terminal for this install.',
    );
    return;
  }
  const command = buildInstallCommand(manager, verdict.spec, dev);
  const classified = classifyTerminalCommand(command);
  if (classified.level === 'blocked') {
    clearPendingPackageInstall();
    await speak(
      `I will not run that by voice: ${classified.reason}. Nothing was typed into the terminal.`,
    );
    return;
  }
  pending = {
    spec: verdict.spec,
    name: verdict.name,
    dev,
    manager,
    command,
    proposedAt: Date.now(),
  };
  setPendingConfirm('packageInstall');
  const already = findDeclaredPackage(project.info, verdict.name);
  const alreadyNote = already
    ? ` It is already declared in ${already.kind === 'devDependencies' ? 'dev dependencies' : 'dependencies'} at ${already.version}, so this would reinstall or update it.`
    : '';
  const managerNote =
    source === 'default'
      ? ' No lockfile was found, so I will use npm.'
      : '';
  const projectName = project.info.name ?? 'this project';
  await speak(
    `Install ${verdict.spec} as a ${dev ? 'dev ' : ''}dependency in ${projectName} with ${manager}.${managerNote}${alreadyNote} ` +
      `The command is: ${command}. ` +
      'Say yes to install it, or no to cancel. Nothing has been installed yet.',
  );
}

/** Spoken yes to a proposed install — re-check, then type it exactly. */
export async function confirmInstallPackage(speak: SpeakFn): Promise<void> {
  if (!pending) {
    await speak(
      'There is no package install waiting for confirmation. Say "install package" plus a name first.',
    );
    return;
  }
  const proposal = pending;
  clearPendingPackageInstall();
  if (isPackageInstallConfirmExpired(proposal.proposedAt, Date.now())) {
    await speak(
      `That install proposal expired, so nothing ran. Say "install package ${proposal.name}" again if you still want it.`,
    );
    return;
  }
  // Second check at confirm time, like the terminal and test flows:
  // the spec must still pass the denylist and the exact command must
  // still pass the terminal classifier.
  const verdict = validateInstallSpec(proposal.spec);
  const classified = classifyTerminalCommand(proposal.command);
  if (!verdict.ok || classified.level === 'blocked') {
    const reason = !verdict.ok ? verdict.reason : classified.reason;
    await speak(
      `I will not run that by voice: ${reason}. Nothing was typed into the terminal.`,
    );
    return;
  }
  const terminal =
    vscode.window.activeTerminal ??
    vscode.window.createTerminal('Blind Coders');
  terminal.show();
  terminal.sendText(proposal.command);
  await speak(
    `Installing ${proposal.spec}: ${proposal.command}. ` +
      'When it finishes, say "list dependencies" to hear it declared, or "read last terminal output" if it failed.',
  );
}

/** Spoken no to a proposed install. */
export async function cancelInstallPackage(speak: SpeakFn): Promise<void> {
  if (!pending) {
    await speak('There is no package install waiting to cancel.');
    return;
  }
  const { spec } = pending;
  clearPendingPackageInstall();
  await speak(`Cancelled. ${spec} was not installed.`);
}

/**
 * Default outdated runner: the manager CLI with a fixed argument
 * list. On Windows the managers are .cmd shims, which Node can only
 * spawn through a shell — safe here because every argument is a
 * literal from outdatedArgs, never spoken input.
 */
const defaultOutdatedRunner: OutdatedRunner = (manager, cwd) =>
  new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    execFile(
      isWindows ? `${manager}.cmd` : manager,
      outdatedArgs(manager),
      {
        cwd,
        timeout: 60_000,
        maxBuffer: 5 * 1024 * 1024,
        windowsHide: true,
        shell: isWindows,
      },
      (error, stdout) => {
        const exitCode =
          error && typeof (error as { code?: unknown }).code === 'number'
            ? ((error as { code: number }).code as number)
            : error
              ? 1
              : 0;
        resolve({ stdout: stdout ?? '', exitCode });
      },
    );
  });

/**
 * "check for outdated packages" — run the manager's report, speak
 * the parsed result. Reporting only: nothing is updated, and a
 * failed check is reported as failed, never as "up to date".
 * Note npm/pnpm/yarn exit non-zero precisely when packages ARE
 * outdated, so the report is judged by its content, not exit code.
 */
export async function checkOutdatedPackages(
  speak: SpeakFn,
  deps: PackageVoiceDeps = {},
): Promise<void> {
  const project = await loadProject();
  if (!project.ok) {
    await speak(project.spoken);
    return;
  }
  const { manager, detected } = project.detection;
  if (!manager) {
    await speak(
      `This project uses ${detected ?? 'an unsupported package manager'}, which I cannot check by voice yet. ` +
        'Use the typed terminal for its outdated report.',
    );
    return;
  }
  await speak(
    `Checking for outdated packages with ${outdatedCommand(manager)}. This can take a few seconds.`,
  );
  const runner = deps.runOutdated ?? defaultOutdatedRunner;
  let result: { stdout: string; exitCode: number };
  try {
    result = await runner(manager, project.root.uri.fsPath);
  } catch {
    await speak(
      `I could not run ${outdatedCommand(manager)}. Nothing was changed. ` +
        `Say "run command ${manager} outdated" to see the report in the terminal.`,
    );
    return;
  }
  const entries = parseOutdatedOutput(manager, result.stdout);
  if (entries.length === 0 && result.exitCode !== 0) {
    await speak(
      `I could not read an outdated report from ${manager} (it exited with code ${result.exitCode}). ` +
        `Nothing was changed, and I will not claim everything is up to date. ` +
        `Say "run command ${manager} outdated" to see the report in the terminal.`,
    );
    return;
  }
  await speak(formatOutdated(entries, manager));
}
