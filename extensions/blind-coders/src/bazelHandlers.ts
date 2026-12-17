/**
 * Bazel reader — VS Code wiring for bazelPure.ts.
 *
 * "Explain this bazel build" reads the active file when
 * it is a BUILD / BUILD.bazel, MODULE.bazel, WORKSPACE /
 * WORKSPACE.bazel or .bzl file; otherwise it looks for a
 * BUILD file beside the active file and for MODULE.bazel
 * / WORKSPACE walking up to the workspace root, so a
 * package in a subfolder answers about its own BUILD
 * first and still names the module above it. Read-only:
 * bazel is never run, nothing is built or fetched, and a
 * file over one megabyte is refused honestly rather than
 * half-read. Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  bazelFileKind,
  formatBazelExplain,
  formatBazelNoFile,
  formatBazelTargetDeps,
  formatBazelTargets,
  formatBazelTooLarge,
} from './bazelPure';
import type {
  BazelCompanion,
  BazelContext,
  BazelLanguage,
} from './bazelPure';

const MAX_BAZEL_BYTES = 1024 * 1024;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

type Load =
  | { ok: true; context: BazelContext }
  | { ok: false; spoken: string };

type Candidate =
  | { state: 'ok'; companion: BazelCompanion }
  | { state: 'tooLarge'; fileName: string }
  | { state: 'missing' };

async function readCandidate(uri: vscode.Uri): Promise<Candidate> {
  const fileName = baseName(uri.fsPath);
  let size: number;
  try {
    // Stat first: a missing file falls through to the next
    // directory, never reads as an empty bazel file.
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return { state: 'missing' };
  }
  if (size > MAX_BAZEL_BYTES) {
    return { state: 'tooLarge', fileName };
  }
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return {
      state: 'ok',
      companion: { fileName, text: new TextDecoder().decode(bytes) },
    };
  } catch {
    return { state: 'missing' };
  }
}

/** First existing file among names in one directory. */
async function readFirst(
  dir: string,
  names: string[],
): Promise<Candidate> {
  for (const name of names) {
    const candidate = await readCandidate(vscode.Uri.file(`${dir}/${name}`));
    if (candidate.state !== 'missing') {
      return candidate;
    }
  }
  return { state: 'missing' };
}

async function loadBazel(language: BazelLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  const folders = vscode.workspace.workspaceFolders ?? [];

  // Directories to walk, nearest first: from the active
  // file's folder up to its workspace root, else every
  // workspace root.
  const directories: string[] = [];
  const containing =
    activePath && editor?.document.uri.scheme === 'file'
      ? folders.find(
          (folder) =>
            activePath === folder.uri.fsPath ||
            activePath.startsWith(`${folder.uri.fsPath}/`) ||
            activePath.startsWith(`${folder.uri.fsPath}\\`),
        )
      : undefined;
  if (containing && activePath) {
    let dir = parentPath(activePath);
    for (;;) {
      directories.push(dir);
      if (dir === containing.uri.fsPath) {
        break;
      }
      const parent = parentPath(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  } else {
    directories.push(...folders.map((folder) => folder.uri.fsPath));
  }
  const besideDir = directories[0];

  const notes: string[] = [];
  const noteTooLarge = (candidate: Candidate): void => {
    if (candidate.state === 'tooLarge') {
      notes.push(formatBazelTooLarge(candidate.fileName, language));
    }
  };

  // MODULE.bazel / WORKSPACE, nearest walking up.
  const findUpwards = async (names: string[]): Promise<Candidate> => {
    for (const dir of directories) {
      const candidate = await readFirst(dir, names);
      if (candidate.state !== 'missing') {
        return candidate;
      }
    }
    return { state: 'missing' };
  };

  let primary: BazelCompanion | undefined;
  if (editor && openName && bazelFileKind(openName)) {
    // The open file itself, unsaved edits included.
    const text = editor.document.getText();
    if (text.length > MAX_BAZEL_BYTES) {
      return { ok: false, spoken: formatBazelTooLarge(openName, language) };
    }
    primary = { fileName: openName, text };
  }

  const buildCandidate =
    besideDir && primary && bazelFileKind(primary.fileName) === 'build'
      ? undefined
      : besideDir
        ? await readFirst(besideDir, ['BUILD.bazel', 'BUILD'])
        : undefined;
  const moduleCandidate =
    primary && bazelFileKind(primary.fileName) === 'module'
      ? undefined
      : await findUpwards(['MODULE.bazel']);
  const workspaceCandidate =
    primary && bazelFileKind(primary.fileName) === 'workspace'
      ? undefined
      : await findUpwards(['WORKSPACE.bazel', 'WORKSPACE']);

  if (!primary) {
    // Prefer the BUILD beside the active file, then the
    // module, then the workspace found walking up.
    for (const candidate of [
      buildCandidate,
      moduleCandidate,
      workspaceCandidate,
    ]) {
      if (candidate?.state === 'ok') {
        primary = candidate.companion;
        break;
      }
      if (candidate?.state === 'tooLarge') {
        return {
          ok: false,
          spoken: formatBazelTooLarge(candidate.fileName, language),
        };
      }
    }
  }
  if (!primary) {
    return { ok: false, spoken: formatBazelNoFile(openName, language) };
  }

  const context: BazelContext = {
    fileName: primary.fileName,
    text: primary.text,
    notes,
  };
  const attach = (
    candidate: Candidate | undefined,
    slot: 'module' | 'workspace' | 'build',
  ): void => {
    if (!candidate) {
      return;
    }
    if (candidate.state === 'ok') {
      if (candidate.companion.fileName !== primary?.fileName) {
        context[slot] = candidate.companion;
      }
    } else {
      noteTooLarge(candidate);
    }
  };
  attach(moduleCandidate, 'module');
  attach(workspaceCandidate, 'workspace');
  attach(buildCandidate, 'build');
  return { ok: true, context };
}

export async function explainBazel(
  speak: SpeakFn,
  language: BazelLanguage = 'en',
): Promise<void> {
  const loaded = await loadBazel(language);
  await speak(
    loaded.ok
      ? formatBazelExplain(loaded.context, language)
      : loaded.spoken,
  );
}

export async function listBazelTargets(
  speak: SpeakFn,
  language: BazelLanguage = 'en',
): Promise<void> {
  const loaded = await loadBazel(language);
  await speak(
    loaded.ok
      ? formatBazelTargets(loaded.context, language)
      : loaded.spoken,
  );
}

export async function bazelTargetDeps(
  speak: SpeakFn,
  target: string | undefined,
  language: BazelLanguage = 'en',
): Promise<void> {
  const loaded = await loadBazel(language);
  await speak(
    loaded.ok
      ? formatBazelTargetDeps(loaded.context, target ?? '', language)
      : loaded.spoken,
  );
}
