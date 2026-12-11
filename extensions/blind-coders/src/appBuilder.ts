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
  * - When a Muse API key is saved, Muse is asked to build the same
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
import { requestMuseAppBuild } from './museExplain';
import { MUSE_API_KEY_SECRET } from './understand';

/** A scaffold held back because its files already exist. */
interface PendingAppBuild {
  template: AppTemplate;
  files: ScaffoldFile[];
  existing: string[];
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
  await writeScaffold(root, files);
  lastBuiltTemplate = { ...template, files };
  await openMainFile(root, template);
  await speak(`${intro}${describeTemplate({ ...template, files })}`);
}

/**
  * Ask Muse to build this template when a key is saved. Returns the
  * validated Muse files, or the deterministic template files (with
  * `enhanced: false`) when there is no key, Muse fails, or its answer
  * does not validate — the caller always has something to write.
  */
async function maybeEnhanceWithMuse(
  template: AppTemplate,
  speak: SpeakFn,
  secrets: vscode.SecretStorage | undefined,
): Promise<{ files: ScaffoldFile[]; enhanced: boolean }> {
  let apiKey: string | undefined;
  try {
    apiKey = (await secrets?.get(MUSE_API_KEY_SECRET))?.trim();
  } catch {
    await speak('Could not read the Muse API key from secure storage. Using the built-in template.');
    return { files: template.files, enhanced: false };
  }
  if (!apiKey) {
    return { files: template.files, enhanced: false };
  }
  const config = vscode.workspace.getConfiguration('blindCoders');
  const answer = await requestMuseAppBuild(
    {
      apiKey,
      model: config.get<string>('museModel'),
      baseUrl: config.get<string>('museBaseUrl'),
    },
    template,
  );
  if (!answer) {
    await speak('Muse could not build this right now, so I used the built-in template.');
    return { files: template.files, enhanced: false };
  }
  const parsed = parseMuseScaffold(answer, template);
  if (!parsed) {
    await speak('Muse sent back something I could not use, so I used the built-in template.');
    return { files: template.files, enhanced: false };
  }
  return { files: parsed, enhanced: true };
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
  const root = workspaceRoot();
  if (!root) {
    await speak('Open a folder first, so I have somewhere to put the files.');
    return;
  }
  const existing: string[] = [];
  for (const file of template.files) {
    if (await fileExists(vscode.Uri.joinPath(root, file.path))) {
      existing.push(file.path);
    }
  }
  if (existing.length > 0) {
    pendingAppBuild = { template, files: template.files, existing };
    const noun = existing.length === 1 ? 'already exists' : 'already exist';
    const pronoun = existing.length === 1 ? 'it' : 'them';
    await speak(
      `${joinList(existing)} ${noun} in this folder. ` +
        `Say yes, replace it to overwrite ${pronoun}, or no, keep it to leave ${pronoun} alone.`,
    );
    return;
  }
  const { files, enhanced } = await maybeEnhanceWithMuse(template, speak, secrets);
  await writeAndDescribe(
    template,
    files,
    root,
    speak,
    enhanced ? 'Built with a little help from Muse. ' : '',
  );
}

/** Second step of an overwrite: write the held-back template files. */
export async function confirmAppBuild(speak: SpeakFn): Promise<void> {
  const pending = pendingAppBuild;
  if (!pending) {
    await speak('Nothing is waiting to be replaced.');
    return;
  }
  pendingAppBuild = undefined;
  const root = workspaceRoot();
  if (!root) {
    await speak('Open a folder first, so I have somewhere to put the files.');
    return;
  }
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
