/**
  * Voice app builder — write a page template into the workspace.
  *
  * "Build me a login page" writes login.html, login.css and login.js
  * into the workspace folder, opens the page, and walks through what
  * was created by voice: what files, what each does, where to edit.
  *
  * Two safety rules:
  * - An existing file is NEVER overwritten silently. When any target
  *   file already exists, the build stops, says which files exist, and
  *   waits for "yes, replace it" or "no, keep it" (see
  *   confirmAppBuild / cancelAppBuild, mirroring the replace confirm
  *   in edit.ts).
  * - When an AI key is saved (Gemini or Muse), the provider is asked
  *   to build the same
  *   file set first; its answer is validated by parseMuseScaffold and
  *   anything unusable falls back to the deterministic template, so a
  *   bad model answer can never write broken files. With no key, the
  *   template is used directly — no network, no key needed.
  *
  * `buildApp` is also callable from the Command Palette (one command
  * per template, registered in extension.ts), where the same overwrite
  * confirm applies.
  */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  APP_TEMPLATES,
  describeTemplate,
  parseMuseScaffold,
} from './appTemplates';
import type { AppTemplate, AppTemplateId, ScaffoldFile } from './appTemplates';
import { aiProviderLabel, requestMuseAppBuild } from './museExplain';
import { resolveAiSettings } from './aiProvider';

/** A scaffold held back because its files already exist. */
interface PendingAppBuild {
  template: AppTemplate;
  files: ScaffoldFile[];
  existing: string[];
  /** Folder the overwrite was confirmed for — never another root. */
  rootPath: string;
}

let pendingAppBuild: PendingAppBuild | undefined;
let lastBuiltTemplate: AppTemplate | undefined;

/** "a, b and c" for spoken file lists. */
function joinList(items: string[]): string {
  if (items.length === 1) {
    return items[0];
  }
  if (items.length === 2) {
    return `${items[0]} and ${items[1]}`;
  }
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

function workspaceRoot(): vscode.Uri | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri;
}

async function fileExists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

async function writeScaffold(root: vscode.Uri, files: ScaffoldFile[]): Promise<void> {
  for (const file of files) {
    await vscode.workspace.fs.writeFile(
      vscode.Uri.joinPath(root, file.path),
      Buffer.from(file.content, 'utf8'),
    );
  }
}

/** Open the template's main HTML file so the user lands on the page. */
async function openMainFile(root: vscode.Uri, template: AppTemplate): Promise<void> {
  const main = template.files.find((file) => file.path.endsWith('.html'));
  if (!main) {
    return;
  }
  const doc = await vscode.workspace.openTextDocument(
    vscode.Uri.joinPath(root, main.path),
  );
  await vscode.window.showTextDocument(doc);
}

async function writeAndDescribe(
  template: AppTemplate,
  files: ScaffoldFile[],
  root: vscode.Uri,
  speak: SpeakFn,
  intro: string,
): Promise<void> {
  try {
    await writeScaffold(root, files);
  } catch {
    await speak(
      'I could not write all the files — the folder may be read-only. Some files may already have been written; check the folder before trying again.',
    );
    return;
  }
  lastBuiltTemplate = { ...template, files };
  try {
    await openMainFile(root, template);
  } catch {
    // The files are written; failing to open one is not a failed build.
  }
  await speak(`${intro}${describeTemplate({ ...template, files })}`);
}

/** Which of the template's target files already exist under root. */
async function existingTargets(
  root: vscode.Uri,
  files: ScaffoldFile[],
): Promise<string[]> {
  const existing: string[] = [];
  for (const file of files) {
    if (await fileExists(vscode.Uri.joinPath(root, file.path))) {
      existing.push(file.path);
    }
  }
  return existing;
}

/** Hold the build and ask before overwriting (shared by both checks). */
async function holdForOverwrite(
  template: AppTemplate,
  files: ScaffoldFile[],
  root: vscode.Uri,
  existing: string[],
  speak: SpeakFn,
): Promise<void> {
  pendingAppBuild = { template, files, existing, rootPath: root.fsPath };
  const noun = existing.length === 1 ? 'already exists' : 'already exist';
  const pronoun = existing.length === 1 ? 'it' : 'them';
  await speak(
    `${joinList(existing)} ${noun} in this folder. ` +
      `Say yes, replace it to overwrite ${pronoun}, or no, keep it to leave ${pronoun} alone.`,
  );
}

/**
  * Ask the AI provider to build this template when a key is saved.
  * Returns the validated AI files, or the deterministic template files
  * (with `enhanced: false`) when there is no key, the provider fails,
  * or its answer does not validate — the caller always has something
  * to write. `helpFrom` names the provider for the spoken intro.
  */
async function maybeEnhanceWithAi(
  template: AppTemplate,
  speak: SpeakFn,
  secrets: vscode.SecretStorage | undefined,
): Promise<{ files: ScaffoldFile[]; enhanced: boolean; helpFrom?: string }> {
  const resolution = await resolveAiSettings(
    secrets,
    vscode.workspace.getConfiguration('blindCoders'),
  );
  if ('problem' in resolution) {
    if (resolution.problem === 'unreadable') {
      await speak('Could not read the AI API key from secure storage. Using the built-in template.');
    }
    return { files: template.files, enhanced: false };
  }
  const label = aiProviderLabel(resolution.settings);
  const answer = await requestMuseAppBuild(resolution.settings, template);
  if (!answer) {
    await speak(`${label} could not build this right now, so I used the built-in template.`);
    return { files: template.files, enhanced: false };
  }
  const parsed = parseMuseScaffold(answer, template);
  if (!parsed) {
    await speak(`${label} sent back something I could not use, so I used the built-in template.`);
    return { files: template.files, enhanced: false };
  }
  return { files: parsed, enhanced: true, helpFrom: label };
}

/**
  * Build one template into the workspace folder. When any target file
  * already exists, nothing is written: the build is held as pending
  * and the user is asked to confirm the overwrite by voice.
  */
export async function buildApp(
  templateId: AppTemplateId,
  speak: SpeakFn,
  secrets?: vscode.SecretStorage,
): Promise<void> {
  const template = APP_TEMPLATES[templateId];
  if (!template) {
    await speak('I do not know that template. Say build me a login page, a signup page, a form, a navbar, or a dashboard.');
    return;
  }
  const root = workspaceRoot();
  if (!root) {
    await speak('Open a folder first, so I have somewhere to put the files.');
    return;
  }
  const existing = await existingTargets(root, template.files);
  if (existing.length > 0) {
    await holdForOverwrite(template, template.files, root, existing, speak);
    return;
  }
  const { files, enhanced, helpFrom } = await maybeEnhanceWithAi(template, speak, secrets);
  // Overwrite protection, second check: the AI call above can take
  // seconds — a file created meanwhile must not be clobbered silently.
  const appeared = await existingTargets(root, files);
  if (appeared.length > 0) {
    await holdForOverwrite(template, files, root, appeared, speak);
    return;
  }
  await writeAndDescribe(
    template,
    files,
    root,
    speak,
    enhanced ? `Built with a little help from ${helpFrom}. ` : '',
  );
}

/** Second step of an overwrite: write the held-back template files. */
export async function confirmAppBuild(speak: SpeakFn): Promise<void> {
  const pending = pendingAppBuild;
  if (!pending) {
    await speak('Nothing is waiting to be replaced.');
    return;
  }
  const root = workspaceRoot();
  if (!root || root.fsPath !== pending.rootPath) {
    pendingAppBuild = undefined;
    await speak(
      'The open folder changed since I asked, so I did not overwrite anything. Say the build command again in this folder.',
    );
    return;
  }
  // If more target files appeared since the prompt, the yes only
  // covered the ones named — ask again about the full set.
  const nowExisting = await existingTargets(root, pending.files);
  if (nowExisting.some((f) => !pending.existing.includes(f))) {
    await holdForOverwrite(
      pending.template,
      pending.files,
      root,
      nowExisting,
      speak,
    );
    return;
  }
  pendingAppBuild = undefined;
  await writeAndDescribe(
    pending.template,
    pending.files,
    root,
    speak,
    `Replaced ${joinList(pending.existing)}. `,
  );
}

/** Second step of an overwrite: keep the existing files, write nothing. */
export async function cancelAppBuild(speak: SpeakFn): Promise<void> {
  if (!pendingAppBuild) {
    await speak('Nothing is waiting to be replaced.');
    return;
  }
  pendingAppBuild = undefined;
  await speak('Kept the existing files. Nothing was overwritten.');
}

/** "What did you just build" — repeat the last walkthrough. */
export async function describeLastBuild(speak: SpeakFn): Promise<void> {
  if (!lastBuiltTemplate) {
    await speak('I have not built anything yet. Say build me a login page to start.');
    return;
  }
  await speak(describeTemplate(lastBuiltTemplate));
}
