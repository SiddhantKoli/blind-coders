/**
 * Dockerfile reader — VS Code wiring for dockerPure.ts.
 *
 * "Explain this dockerfile" speaks the build shape of the open
 * Dockerfile / Dockerfile.* / *.dockerfile: stages, base images,
 * workdir, exposed ports, env key names only, user, copies and
 * entrypoint/cmd. "What base image does this use" and "what ports
 * does this expose" answer narrowly; "check this dockerfile"
 * speaks capped static warnings. Deterministic and offline: no
 * image is built or run, and env/arg values are discarded by the
 * parser before any string here is built. Nothing edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatDockerBaseImage,
  formatDockerCheck,
  formatDockerExplain,
  formatDockerNoEditor,
  formatDockerPorts,
  formatNotDockerfile,
  isDockerfileName,
} from './dockerPure';
import type { DockerLanguage } from './dockerPure';

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

interface DockerDocument {
  name: string;
  text: string;
}

/**
 * The active editor as a Dockerfile, speaking the refusal (no
 * editor, or the open file named as not a Dockerfile) when it is
 * not one. A document VS Code already identifies as dockerfile
 * language counts even under an unusual name.
 */
async function activeDockerDocument(
  speak: SpeakFn,
  language: DockerLanguage,
): Promise<DockerDocument | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatDockerNoEditor(language));
    return undefined;
  }
  const name = baseName(editor.document.fileName);
  if (
    !isDockerfileName(name) &&
    editor.document.languageId !== 'dockerfile'
  ) {
    await speak(formatNotDockerfile(name, language));
    return undefined;
  }
  return { name, text: editor.document.getText() };
}

export async function explainDockerfile(
  speak: SpeakFn,
  language: DockerLanguage = 'en',
): Promise<void> {
  const doc = await activeDockerDocument(speak, language);
  if (doc) {
    await speak(formatDockerExplain(doc.text, doc.name, language));
  }
}

export async function dockerBaseImage(
  speak: SpeakFn,
  language: DockerLanguage = 'en',
): Promise<void> {
  const doc = await activeDockerDocument(speak, language);
  if (doc) {
    await speak(formatDockerBaseImage(doc.text, doc.name, language));
  }
}

export async function dockerPorts(
  speak: SpeakFn,
  language: DockerLanguage = 'en',
): Promise<void> {
  const doc = await activeDockerDocument(speak, language);
  if (doc) {
    await speak(formatDockerPorts(doc.text, doc.name, language));
  }
}

export async function checkDockerfile(
  speak: SpeakFn,
  language: DockerLanguage = 'en',
): Promise<void> {
  const doc = await activeDockerDocument(speak, language);
  if (doc) {
    await speak(formatDockerCheck(doc.text, doc.name, language));
  }
}
