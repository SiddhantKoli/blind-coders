/**
 * Environment-variable usage reader — VS Code wiring for
 * envUsagePure.ts.
 *
 * "What environment variables does this code use" scans the
 * active code file (unsaved changes included), or the
 * workspace when no code file is in front of the user. The
 * missing-from-example and documented-but-unused questions
 * scan the workspace (bounded: candidate, file and size
 * caps, dependency/generated folders excluded, secret and
 * binary paths refused by name before opening) and compare
 * names against the project's `.env.example` / `.env.sample`
 * / `.env.template`, parsed for key names only.
 *
 * A real `.env` is NEVER opened here: example candidates
 * are refused unless their name is exactly an example name,
 * env files are excluded from the code scan by name, and an
 * env file in the active editor is refused as not code
 * (the safe env reader owns it). Values are never read into
 * a spoken string: the pure layer keeps names, counts,
 * files and has-fallback booleans only. Read-only, offline.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { isEnvFileName, isExampleEnvFileName } from './envPure';
import {
  ENV_USAGE_MAX_FILE_CHARS,
  ENV_USAGE_MAX_FILES,
  formatEnvFileNotCode,
  formatEnvUsage,
  formatEnvUsageMissing,
  formatEnvUsageUnused,
  formatNoExampleForEnvUsage,
  formatNoFileForEnvUsage,
  isEnvUsageScannablePath,
  parseDocumentedEnvKeys,
  scanEnvUsage,
} from './envUsagePure';
import type {
  EnvUsageFile,
  EnvUsageLanguage,
  EnvUsageScan,
} from './envUsagePure';
import {
  isWorkspaceSearchablePath,
  looksBinaryText,
} from './workspaceSearchPure';

/** Candidates listed before filtering; the scan cap is far lower. */
const CANDIDATE_LIMIT = 1000;
const EXCLUDE_GLOB =
  '{**/node_modules/**,**/.git/**,**/out/**,**/dist/**,**/build/**,' +
  '**/vendor/**,**/coverage/**,**/.next/**}';
const EXAMPLE_NAMES = ['.env.example', '.env.sample', '.env.template'];

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function relativeName(uri: vscode.Uri): string {
  try {
    return vscode.workspace.asRelativePath(uri, false) || uri.fsPath;
  } catch {
    return uri.fsPath;
  }
}

/**
 * Bounded workspace scan, following workspaceSearchHandlers:
 * candidates in path order, secret/binary/generated paths
 * refused by name, oversized files refused by stat size
 * before opening, open documents preferred so unsaved edits
 * count, and every cap that bites marks the scan partial.
 */
async function scanWorkspace(): Promise<EnvUsageScan> {
  const candidates = await vscode.workspace.findFiles(
    '**/*',
    EXCLUDE_GLOB,
    CANDIDATE_LIMIT,
  );
  const ordered = [...candidates].sort((a, b) =>
    relativeName(a).localeCompare(relativeName(b)),
  );
  const files: EnvUsageFile[] = [];
  let skipped = 0;
  let candidateTruncated = candidates.length >= CANDIDATE_LIMIT;
  for (const uri of ordered) {
    const path = relativeName(uri);
    if (!isWorkspaceSearchablePath(path) || !isEnvUsageScannablePath(path)) {
      skipped += 1;
      continue;
    }
    if (files.length >= ENV_USAGE_MAX_FILES) {
      candidateTruncated = true;
      break;
    }
    const open = vscode.workspace.textDocuments?.find(
      (doc) => doc.uri.fsPath === uri.fsPath,
    );
    let text: string;
    try {
      if (open) {
        text = open.getText();
      } else {
        const stat = await vscode.workspace.fs.stat(uri);
        if (stat.size > ENV_USAGE_MAX_FILE_CHARS) {
          skipped += 1;
          continue;
        }
        text = new TextDecoder().decode(
          await vscode.workspace.fs.readFile(uri),
        );
      }
    } catch {
      skipped += 1;
      continue;
    }
    if (looksBinaryText(text)) {
      skipped += 1;
      continue;
    }
    files.push({ path, text });
  }
  const scan = scanEnvUsage(files, { candidateTruncated });
  scan.filesSkipped += skipped;
  return scan;
}

function hasWorkspace(): boolean {
  return (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
}

export async function envVarsUsed(
  speak: SpeakFn,
  language: EnvUsageLanguage = 'en',
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (editor) {
    const fileName = baseName(editor.document.fileName);
    if (isEnvFileName(fileName)) {
      await speak(formatEnvFileNotCode(fileName, language));
      return;
    }
    const scan = scanEnvUsage([
      { path: fileName, text: editor.document.getText() },
    ]);
    await speak(formatEnvUsage(scan, fileName, language));
    return;
  }
  if (!hasWorkspace()) {
    await speak(formatNoFileForEnvUsage(language));
    return;
  }
  const scan = await scanWorkspace();
  const scope =
    language === 'hi'
      ? `यह project (${scan.filesScanned} files scan हुईं)`
      : `This project (${scan.filesScanned} files scanned)`;
  await speak(formatEnvUsage(scan, scope, language));
}

interface ExampleFile {
  name: string;
  documented: string[];
}

/**
 * The project's example file, key names only. An open
 * example document wins; otherwise the shallowest
 * `.env.example` / `.env.sample` / `.env.template` in the
 * workspace. Anything whose name is not exactly an example
 * name — above all a real `.env` — is refused unread.
 */
async function findExampleFile(): Promise<ExampleFile | undefined> {
  const open = vscode.workspace.textDocuments?.find((doc) =>
    isExampleEnvFileName(doc.fileName),
  );
  if (open) {
    return {
      name: baseName(open.fileName),
      documented: parseDocumentedEnvKeys(open.getText()),
    };
  }
  for (const name of EXAMPLE_NAMES) {
    const uris = await vscode.workspace.findFiles(
      `**/${name}`,
      EXCLUDE_GLOB,
      20,
    );
    const ordered = [...uris]
      .filter((uri) => isExampleEnvFileName(uri.fsPath))
      .sort(
        (a, b) =>
          relativeName(a).split('/').length -
            relativeName(b).split('/').length ||
          relativeName(a).localeCompare(relativeName(b)),
      );
    const uri = ordered[0];
    if (!uri) {
      continue;
    }
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.size > ENV_USAGE_MAX_FILE_CHARS) {
        continue;
      }
      const text = new TextDecoder().decode(
        await vscode.workspace.fs.readFile(uri),
      );
      return { name, documented: parseDocumentedEnvKeys(text) };
    } catch {
      continue;
    }
  }
  return undefined;
}

async function compareWithExample(
  speak: SpeakFn,
  language: EnvUsageLanguage,
  format: typeof formatEnvUsageMissing,
): Promise<void> {
  if (!hasWorkspace()) {
    await speak(formatNoFileForEnvUsage(language));
    return;
  }
  const example = await findExampleFile();
  if (!example) {
    await speak(formatNoExampleForEnvUsage(language));
    return;
  }
  const scan = await scanWorkspace();
  await speak(format(scan, example.documented, example.name, language));
}

export async function envVarsMissingFromExample(
  speak: SpeakFn,
  language: EnvUsageLanguage = 'en',
): Promise<void> {
  await compareWithExample(speak, language, formatEnvUsageMissing);
}

export async function documentedEnvVarsUnused(
  speak: SpeakFn,
  language: EnvUsageLanguage = 'en',
): Promise<void> {
  await compareWithExample(speak, language, formatEnvUsageUnused);
}
