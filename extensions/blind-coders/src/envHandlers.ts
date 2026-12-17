/**
 * Safe env reader — VS Code wiring for envPure.ts.
 *
 * Lists key names in the open .env file, answers whether a key is
 * set (and empty or not), compares .env with its .env.example
 * sibling or an open example, and lists the project's env
 * filenames. Values are never spoken, logged or stored: the pure
 * parser discards them before any string here is built, and the
 * only file content read beyond the active editor is the example
 * sibling being compared — whose values get the same treatment.
 * Nothing here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatEnvCompare,
  formatEnvFileList,
  formatEnvKeyCheck,
  formatEnvKeyList,
  formatEnvNoEditor,
  formatEnvValuesRefused,
  formatNoEnvExample,
  formatNotEnvFile,
  isEnvFileName,
  isExampleEnvFileName,
} from './envPure';
import type { EnvLanguage } from './envPure';

/** Workspace scan cap for the env filename listing. */
const ENV_SCAN_CAP = 200;
const EXCLUDE_GLOB = '**/{node_modules,.git,dist,out,vendor}/**';
const EXAMPLE_NAMES = ['.env.example', '.env.sample', '.env.template'];

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function dirName(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut > 0 ? path.slice(0, cut) : path;
}

interface EnvDocument {
  name: string;
  text: string;
  fsPath: string;
}

/**
 * The active editor as an env document, speaking the refusal (no
 * editor, or the open file named as not an env file) when it is not
 * one.
 */
async function activeEnvDocument(
  speak: SpeakFn,
  language: EnvLanguage,
): Promise<EnvDocument | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatEnvNoEditor(language));
    return undefined;
  }
  const name = baseName(editor.document.fileName);
  if (!isEnvFileName(name)) {
    await speak(formatNotEnvFile(name, language));
    return undefined;
  }
  return {
    name,
    text: editor.document.getText(),
    fsPath: editor.document.uri.fsPath,
  };
}

export async function listEnvKeys(
  speak: SpeakFn,
  language: EnvLanguage = 'en',
): Promise<void> {
  const doc = await activeEnvDocument(speak, language);
  if (doc) {
    await speak(formatEnvKeyList(doc.text, doc.name, language));
  }
}

export async function checkEnvKey(
  key: string,
  speak: SpeakFn,
  language: EnvLanguage = 'en',
): Promise<void> {
  const doc = await activeEnvDocument(speak, language);
  if (doc) {
    await speak(formatEnvKeyCheck(doc.text, doc.name, key, language));
  }
}

export async function refuseEnvValues(
  speak: SpeakFn,
  language: EnvLanguage = 'en',
): Promise<void> {
  await speak(formatEnvValuesRefused(language));
}

/** An open document by exact path, so unsaved edits win over disk. */
function openDocument(fsPath: string): EnvDocument | undefined {
  const doc = vscode.workspace.textDocuments.find(
    (candidate) => candidate.uri.fsPath === fsPath,
  );
  return doc
    ? { name: baseName(doc.fileName), text: doc.getText(), fsPath }
    : undefined;
}

/** Read a sibling file by name if it exists; undefined when absent. */
async function readSibling(
  fromFsPath: string,
  name: string,
): Promise<EnvDocument | undefined> {
  const uri = vscode.Uri.joinPath(
    vscode.Uri.file(dirName(fromFsPath)),
    name,
  );
  const open = openDocument(uri.fsPath);
  if (open) {
    return open;
  }
  try {
    await vscode.workspace.fs.stat(uri);
  } catch {
    return undefined;
  }
  const bytes = await vscode.workspace.fs.readFile(uri);
  return { name, text: new TextDecoder().decode(bytes), fsPath: uri.fsPath };
}

/** Open env documents of one kind (example templates or real ones). */
function openEnvDocuments(example: boolean): EnvDocument[] {
  return vscode.workspace.textDocuments
    .filter(
      (doc) =>
        isEnvFileName(doc.fileName) &&
        isExampleEnvFileName(doc.fileName) === example,
    )
    .map((doc) => ({
      name: baseName(doc.fileName),
      text: doc.getText(),
      fsPath: doc.uri.fsPath,
    }));
}

export async function compareEnvExample(
  speak: SpeakFn,
  language: EnvLanguage = 'en',
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const active =
    editor && isEnvFileName(editor.document.fileName)
      ? {
          name: baseName(editor.document.fileName),
          text: editor.document.getText(),
          fsPath: editor.document.uri.fsPath,
        }
      : undefined;

  let env: EnvDocument | undefined;
  let example: EnvDocument | undefined;
  if (active && isExampleEnvFileName(active.name)) {
    example = active;
    env =
      openEnvDocuments(false).find(
        (doc) => dirName(doc.fsPath) === dirName(active.fsPath),
      ) ??
      openEnvDocuments(false)[0] ??
      (await readSibling(active.fsPath, '.env'));
  } else if (active) {
    env = active;
    example =
      openEnvDocuments(true).find(
        (doc) => dirName(doc.fsPath) === dirName(active.fsPath),
      ) ?? openEnvDocuments(true)[0];
    if (!example) {
      for (const name of EXAMPLE_NAMES) {
        example = await readSibling(active.fsPath, name);
        if (example) {
          break;
        }
      }
    }
  } else {
    // No env file in front of the user: both sides open still works.
    env = openEnvDocuments(false)[0];
    example = openEnvDocuments(true)[0];
  }

  if (!env || !example) {
    if (env && !example) {
      await speak(formatNoEnvExample(env.name, language));
    } else if (editor && !active) {
      await speak(
        formatNotEnvFile(baseName(editor.document.fileName), language),
      );
    } else {
      await speak(formatEnvNoEditor(language));
    }
    return;
  }
  await speak(
    formatEnvCompare(env.text, env.name, example.text, example.name, language),
  );
}

export async function listEnvFiles(
  speak: SpeakFn,
  language: EnvLanguage = 'en',
): Promise<void> {
  const uris = await vscode.workspace.findFiles(
    '**/.env*',
    EXCLUDE_GLOB,
    ENV_SCAN_CAP,
  );
  const relativePaths = uris.map((uri) =>
    vscode.workspace.asRelativePath(uri),
  );
  await speak(
    formatEnvFileList(relativePaths, language, uris.length >= ENV_SCAN_CAP),
  );
}
