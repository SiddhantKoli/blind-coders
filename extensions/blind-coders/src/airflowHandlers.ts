/**
 * Airflow DAG reader — VS Code wiring for airflowPure.ts.
 *
 * "Explain this dag" reads the active file itself when it
 * looks like a DAG file (it contains DAG( or @dag outside
 * strings and comments, unsaved edits included). Otherwise
 * it looks in a dags folder beside the active file: one
 * DAG file there is read, several are listed by name
 * (capped) so the user can open the one they mean, and
 * none is said honestly. A file over one megabyte is
 * refused rather than half-read. Read-only and offline:
 * Airflow and Python are never run and the file is never
 * imported. Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  AIRFLOW_MAX_BYTES,
  formatAirflowDagFiles,
  formatAirflowExplain,
  formatAirflowNoFile,
  formatAirflowTaskDependencies,
  formatAirflowTasks,
  formatAirflowTooLarge,
  looksLikeAirflowDag,
} from './airflowPure';
import type {
  AirflowDirection,
  AirflowLanguage,
} from './airflowPure';

/** Python files inspected in a dags folder, at most. */
const DAG_SCAN_CAP = 25;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).at(-1) ?? fsPath;
}

function parentPath(fsPath: string): string {
  const cut = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
  return cut > 0 ? fsPath.slice(0, cut) : fsPath;
}

type Load =
  | { ok: true; fileName: string; text: string }
  | { ok: false; spoken: string };

/** dags folders to inspect, nearest first, deduplicated. */
function dagsFolders(): string[] {
  const folders: string[] = [];
  const add = (dir: string): void => {
    if (dir && !folders.includes(dir)) {
      folders.push(dir);
    }
  };
  const editor = vscode.window.activeTextEditor;
  const activePath =
    editor?.document.uri.scheme === 'file'
      ? editor.document.uri.fsPath
      : undefined;
  if (activePath) {
    const parent = parentPath(activePath);
    add(`${parent}/dags`);
    if (baseName(parent).toLowerCase() === 'dags') {
      add(parent);
    }
  } else {
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      add(`${folder.uri.fsPath}/dags`);
      if (baseName(folder.uri.fsPath).toLowerCase() === 'dags') {
        add(folder.uri.fsPath);
      }
    }
  }
  return folders;
}

async function loadDag(language: AirflowLanguage): Promise<Load> {
  const editor = vscode.window.activeTextEditor;
  const activePath = editor?.document.uri.fsPath;
  const openName = activePath ? baseName(activePath) : undefined;
  if (editor) {
    const text = editor.document.getText();
    if (looksLikeAirflowDag(text)) {
      if (text.length > AIRFLOW_MAX_BYTES) {
        return {
          ok: false,
          spoken: formatAirflowTooLarge(
            openName ?? 'This file',
            language,
          ),
        };
      }
      return { ok: true, fileName: openName ?? 'dag.py', text };
    }
  }

  const dagFiles: { name: string; text: string }[] = [];
  const tooLarge: string[] = [];
  for (const dir of dagsFolders()) {
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(
        vscode.Uri.file(dir),
      );
    } catch {
      continue;
    }
    const pythonFiles = entries
      .filter(
        ([name, type]) =>
          type !== vscode.FileType.Directory &&
          name.toLowerCase().endsWith('.py'),
      )
      .map(([name]) => name)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, DAG_SCAN_CAP);
    for (const name of pythonFiles) {
      const uri = vscode.Uri.file(`${dir}/${name}`);
      let size: number;
      try {
        size = (await vscode.workspace.fs.stat(uri)).size;
      } catch {
        continue;
      }
      if (size > AIRFLOW_MAX_BYTES) {
        tooLarge.push(name);
        continue;
      }
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const text = new TextDecoder().decode(bytes);
        if (looksLikeAirflowDag(text)) {
          dagFiles.push({ name, text });
        }
      } catch {
        continue;
      }
    }
    if (dagFiles.length > 0 || tooLarge.length > 0) {
      break;
    }
  }

  if (dagFiles.length === 1 && tooLarge.length === 0) {
    return {
      ok: true,
      fileName: dagFiles[0].name,
      text: dagFiles[0].text,
    };
  }
  if (dagFiles.length + tooLarge.length > 1) {
    return {
      ok: false,
      spoken: formatAirflowDagFiles(
        [...dagFiles.map((file) => file.name), ...tooLarge],
        language,
      ),
    };
  }
  if (tooLarge.length === 1) {
    return {
      ok: false,
      spoken: formatAirflowTooLarge(tooLarge[0], language),
    };
  }
  return { ok: false, spoken: formatAirflowNoFile(openName, language) };
}

export async function explainAirflowDag(
  speak: SpeakFn,
  language: AirflowLanguage = 'en',
): Promise<void> {
  const loaded = await loadDag(language);
  await speak(
    loaded.ok
      ? formatAirflowExplain(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function listAirflowDagTasks(
  speak: SpeakFn,
  language: AirflowLanguage = 'en',
): Promise<void> {
  const loaded = await loadDag(language);
  await speak(
    loaded.ok
      ? formatAirflowTasks(loaded.text, language, loaded.fileName)
      : loaded.spoken,
  );
}

export async function airflowTaskDependencies(
  speak: SpeakFn,
  task: string | undefined,
  language: AirflowLanguage = 'en',
  direction: AirflowDirection = 'both',
): Promise<void> {
  const loaded = await loadDag(language);
  await speak(
    loaded.ok
      ? formatAirflowTaskDependencies(
          loaded.text,
          task,
          language,
          loaded.fileName,
          direction,
        )
      : loaded.spoken,
  );
}
