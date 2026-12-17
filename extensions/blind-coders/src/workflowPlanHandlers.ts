/**
 * Capability-aware workflow planner — VS Code wiring for
 * workflowPlanPure.ts.
 *
 * The capability probe looks at workspace markers only:
 * a .git entry, a package.json whose text names a test or
 * build script, a tsconfig, and a README. It never reads
 * secret files, and it never reads or speaks any key
 * value: handlers have no access to secret storage, so
 * the AI key and the terminal are reported honestly as
 * unknown rather than guessed. The planner only plans —
 * nothing here executes a step, commits, pushes or runs
 * anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatCapabilities,
  formatNoWorkspace,
  formatUnknownGoal,
  formatWorkflowList,
  formatWorkflowPlan,
  matchWorkflow,
} from './workflowPlanPure';
import type {
  Capabilities,
  WorkflowLanguage,
} from './workflowPlanPure';

const PACKAGE_JSON_MAX_BYTES = 1024 * 1024;

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

async function readPackageJsonText(
  root: vscode.Uri,
): Promise<string | undefined> {
  const uri = vscode.Uri.joinPath(root, 'package.json');
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.size > PACKAGE_JSON_MAX_BYTES) {
      return undefined;
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > PACKAGE_JSON_MAX_BYTES) {
      return undefined;
    }
    return Buffer.from(bytes).toString('utf8');
  } catch {
    return undefined;
  }
}

/**
 * Script presence is read as text only: whether a "test"
 * or "build"/"compile" script name appears. Script values
 * are never spoken.
 */
function hasScript(packageText: string | undefined, names: string[]): boolean {
  if (!packageText) {
    return false;
  }
  return names.some((name) =>
    new RegExp(`"${name}"\\s*:`).test(packageText),
  );
}

export async function probeCapabilities(): Promise<
  Capabilities | undefined
> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    return undefined;
  }
  const root = folder.uri;
  const [git, readme, tsconfig, packageText] = await Promise.all([
    exists(vscode.Uri.joinPath(root, '.git')),
    (async () =>
      (await exists(vscode.Uri.joinPath(root, 'README.md'))) ||
      (await exists(vscode.Uri.joinPath(root, 'README'))))(),
    exists(vscode.Uri.joinPath(root, 'tsconfig.json')),
    readPackageJsonText(root),
  ]);
  return {
    git: git ? 'present' : 'missing',
    tests: hasScript(packageText, ['test']) ? 'present' : 'missing',
    // No secret access from handlers, by design: whether an
    // AI key is set cannot be checked here without reading
    // a key value, so it stays honestly unknown.
    ai: 'unknown',
    terminal: 'unknown',
    readme: readme ? 'present' : 'missing',
    build:
      hasScript(packageText, ['build', 'compile']) || tsconfig
        ? 'present'
        : 'missing',
  };
}

export async function planWorkflow(
  speak: SpeakFn,
  goal: string | undefined,
  language: WorkflowLanguage = 'en',
): Promise<void> {
  const workflow = goal ? matchWorkflow(goal) : undefined;
  if (!goal) {
    await speak(formatWorkflowList(language));
    return;
  }
  if (!workflow) {
    await speak(formatUnknownGoal(goal, language));
    return;
  }
  const capabilities = await probeCapabilities();
  if (!capabilities) {
    await speak(formatNoWorkspace(language));
    return;
  }
  await speak(formatWorkflowPlan(workflow, capabilities, language));
}

export async function listWorkflows(
  speak: SpeakFn,
  language: WorkflowLanguage = 'en',
): Promise<void> {
  await speak(formatWorkflowList(language));
}

export async function workflowCapabilities(
  speak: SpeakFn,
  goal: string | undefined,
  language: WorkflowLanguage = 'en',
): Promise<void> {
  const capabilities = await probeCapabilities();
  if (!capabilities) {
    await speak(formatNoWorkspace(language));
    return;
  }
  const workflow = goal ? matchWorkflow(goal) : undefined;
  if (goal && !workflow) {
    await speak(formatUnknownGoal(goal, language));
    return;
  }
  await speak(formatCapabilities(capabilities, language, workflow));
}
