/**
 * GitHub Actions workflow reader — VS Code wiring for
 * actionsPure.ts.
 *
 * "Explain this workflow" reads the whole open file when it is a
 * workflow: a .github/workflows/*.yml|yaml file, or any YAML file
 * with both a top-level `on:` and `jobs:`. Anything else is refused
 * by name, and malformed YAML is refused with its line instead of
 * being described as if it were fine. "What jobs are in this
 * workflow" and "when does this workflow run" answer the same file
 * more narrowly. Deterministic and offline: no AI call, no GitHub
 * API, the workflow is never run, and secret/env values are never
 * spoken — names only. Asked in Hindi, answers are spoken in
 * Hindi. Nothing here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatWorkflowExplain,
  formatWorkflowJobs,
  formatWorkflowMalformed,
  formatWorkflowNoEditor,
  formatWorkflowNotWorkflow,
  formatWorkflowTriggers,
  isWorkflowFilePath,
  isYamlFileName,
  parseWorkflow,
} from './actionsPure';
import type { ActionsLanguage, WorkflowInfo } from './actionsPure';

async function withWorkflow(
  speak: SpeakFn,
  language: ActionsLanguage,
  use: (info: WorkflowInfo) => string,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatWorkflowNoEditor(language));
    return;
  }
  const document = editor.document;
  const fileName = document.fileName;
  const inWorkflowsDir = isWorkflowFilePath(fileName);
  const yaml =
    inWorkflowsDir ||
    isYamlFileName(fileName) ||
    document.languageId === 'yaml';
  if (!yaml) {
    await speak(formatWorkflowNotWorkflow(fileName, language));
    return;
  }
  const parsed = parseWorkflow(document.getText());
  if (!parsed.ok) {
    await speak(
      parsed.kind === 'malformed'
        ? formatWorkflowMalformed(fileName, parsed, language)
        : formatWorkflowNotWorkflow(fileName, language, inWorkflowsDir),
    );
    return;
  }
  await speak(use(parsed.info));
}

/** "Explain this workflow" — name, triggers, jobs, permissions. */
export async function explainWorkflow(
  speak: SpeakFn,
  language: ActionsLanguage = 'en',
): Promise<void> {
  await withWorkflow(speak, language, (info) =>
    formatWorkflowExplain(info, language),
  );
}

/** "What jobs are in this workflow". */
export async function workflowJobs(
  speak: SpeakFn,
  language: ActionsLanguage = 'en',
): Promise<void> {
  await withWorkflow(speak, language, (info) =>
    formatWorkflowJobs(info, language),
  );
}

/** "When does this workflow run". */
export async function workflowTriggers(
  speak: SpeakFn,
  language: ActionsLanguage = 'en',
): Promise<void> {
  await withWorkflow(speak, language, (info) =>
    formatWorkflowTriggers(info, language),
  );
}
