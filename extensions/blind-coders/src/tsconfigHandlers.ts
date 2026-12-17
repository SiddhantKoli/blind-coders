/**
 * tsconfig / jsconfig reader — VS Code wiring for tsconfigPure.ts
 * (loop 22, FEATURE BC).
 *
 * "Explain this tsconfig" reads the active file when it is a
 * tsconfig / jsconfig (unsaved text included), otherwise the
 * workspace root tsconfig.json / jsconfig.json, otherwise the
 * shallowest tsconfig in the workspace — and always names the
 * file it read. "Is strict mode on" and "what target does this
 * compile to" answer from the same merged summary.
 *
 * The extends chain is resolved on disk: relative specifiers
 * against the config that wrote them (".json" added when missing,
 * a folder means its tsconfig.json), package specifiers such as
 * "@tsconfig/node20" through node_modules walking up from the
 * config folder. A base that is open with unsaved changes is read
 * from the editor, not from stale disk text. A base that cannot
 * be found is named as unresolved by the summary and inherited
 * settings are reported unknown, never guessed. Package.json
 * "exports" maps for extends packages are not followed — that
 * surfaces as an unresolved base, said out loud. Nothing here
 * edits anything. Asked in Hindi, answers are spoken in Hindi.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatTsconfigExplain,
  formatTsconfigFailure,
  formatTsconfigStrict,
  formatTsconfigTarget,
  isTsconfigFileName,
  summarizeTsconfig,
} from './tsconfigPure';
import type {
  ExtendsResolver,
  ResolvedExtends,
  TsconfigLanguage,
  TsconfigSummary,
} from './tsconfigPure';

const MAX_CONFIG_BYTES = 1024 * 1024;

function baseName(fsPath: string): string {
  return fsPath.split(/[\\/]/).pop() ?? fsPath;
}

/** Forward slashes, "." and ".." resolved, drive letter kept. */
function normalizeFsPath(fsPath: string): string {
  const slashed = fsPath.replace(/\\/g, '/');
  const drive = /^[a-zA-Z]:/.exec(slashed)?.[0] ?? '';
  const rest = slashed.slice(drive.length);
  const absolute = rest.startsWith('/');
  const parts: string[] = [];
  for (const part of rest.split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') {
        parts.pop();
      } else if (!absolute && !drive) {
        parts.push(part);
      }
      continue;
    }
    parts.push(part);
  }
  const joined = parts.join('/');
  if (drive) {
    return `${drive}/${joined}`;
  }
  return absolute ? `/${joined}` : joined || '.';
}

function dirname(fsPath: string): string {
  const normalized = normalizeFsPath(fsPath);
  const cut = normalized.lastIndexOf('/');
  if (cut <= 0) {
    return normalized.startsWith('/') ? '/' : '.';
  }
  return normalized.slice(0, cut);
}

function joinFsPath(...parts: string[]): string {
  return normalizeFsPath(parts.join('/'));
}

async function readConfigFile(
  fsPath: string,
): Promise<ResolvedExtends | undefined> {
  const normalized = normalizeFsPath(fsPath);
  // An open document wins over disk: the user may have unsaved
  // edits in the base config they are asking about.
  const open = vscode.workspace.textDocuments.find(
    (document) => normalizeFsPath(document.uri.fsPath) === normalized,
  );
  if (open) {
    return { id: normalized, name: baseName(normalized), text: open.getText() };
  }
  try {
    const uri = vscode.Uri.file(normalized);
    const stat = await vscode.workspace.fs.stat(uri);
    if ((stat.type & vscode.FileType.Directory) !== 0 || stat.size > MAX_CONFIG_BYTES) {
      return undefined;
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > MAX_CONFIG_BYTES) {
      return undefined;
    }
    return {
      id: normalized,
      name: baseName(normalized),
      text: Buffer.from(bytes).toString('utf8'),
    };
  } catch {
    return undefined;
  }
}

/** Candidate files for one extends specifier, most specific first. */
function extendsCandidates(spec: string, fromId: string): string[] {
  const fromDir = dirname(fromId);
  const withVariants = (base: string): string[] => {
    if (/\.jsonc?$/i.test(base)) {
      return [base];
    }
    return [base, `${base}.json`, joinFsPath(base, 'tsconfig.json')];
  };
  if (
    spec.startsWith('./') ||
    spec.startsWith('../') ||
    spec.startsWith('/') ||
    /^[a-zA-Z]:[\\/]/.test(spec)
  ) {
    const base = spec.startsWith('/') || /^[a-zA-Z]:/.test(spec)
      ? normalizeFsPath(spec)
      : joinFsPath(fromDir, spec);
    return withVariants(base);
  }
  // Package specifier: node_modules walking up from the config.
  const candidates: string[] = [];
  let dir = fromDir;
  for (let level = 0; level < 12; level++) {
    const inModules = joinFsPath(dir, 'node_modules', spec);
    if (/\.jsonc?$/i.test(spec)) {
      candidates.push(inModules);
    } else {
      candidates.push(
        joinFsPath(inModules, 'tsconfig.json'),
        `${inModules}.json`,
        inModules,
      );
    }
    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return candidates;
}

const resolveExtends: ExtendsResolver = async (spec, fromId) => {
  for (const candidate of extendsCandidates(spec, fromId)) {
    const found = await readConfigFile(candidate);
    if (found) {
      return found;
    }
  }
  return undefined;
};

interface FoundConfig {
  id: string;
  name: string;
  text: string;
}

/**
 * The config the user means: the active tsconfig / jsconfig,
 * else a workspace-root one, else the shallowest in the
 * workspace. Undefined after speaking why not.
 */
async function findConfig(
  language: TsconfigLanguage,
  speak: SpeakFn,
): Promise<FoundConfig | undefined> {
  const editor = vscode.window.activeTextEditor;
  if (editor && isTsconfigFileName(editor.document.fileName)) {
    return {
      id: normalizeFsPath(editor.document.uri.fsPath),
      name: baseName(editor.document.fileName),
      text: editor.document.getText(),
    };
  }
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    for (const name of ['tsconfig.json', 'jsconfig.json']) {
      const found = await readConfigFile(
        joinFsPath(folder.uri.fsPath, name),
      );
      if (found) {
        return found;
      }
    }
  }
  try {
    const uris = await vscode.workspace.findFiles(
      '**/tsconfig*.json',
      '**/node_modules/**',
      20,
    );
    const candidates = uris
      .filter(
        (uri) =>
          isTsconfigFileName(uri.fsPath) &&
          !/[\\/]node_modules[\\/]/.test(uri.fsPath),
      )
      .sort((a, b) => {
        const byName =
          Number(baseName(b.fsPath) === 'tsconfig.json') -
          Number(baseName(a.fsPath) === 'tsconfig.json');
        if (byName !== 0) {
          return byName;
        }
        return (
          a.fsPath.split(/[\\/]/).length - b.fsPath.split(/[\\/]/).length
        );
      });
    for (const uri of candidates) {
      const found = await readConfigFile(uri.fsPath);
      if (found) {
        return found;
      }
    }
  } catch {
    // No search available: fall through to the honest answer.
  }
  await speak(
    editor
      ? formatTsconfigFailure(
          'notTsconfig',
          language,
          baseName(editor.document.fileName),
        )
      : formatTsconfigFailure('noFile', language),
  );
  return undefined;
}

async function withSummary(
  speak: SpeakFn,
  language: TsconfigLanguage,
  use: (summary: TsconfigSummary) => string,
): Promise<void> {
  const config = await findConfig(language, speak);
  if (!config) {
    return;
  }
  const result = await summarizeTsconfig(
    config.text,
    config.name,
    resolveExtends,
    config.id,
  );
  if (!result.ok) {
    const detail =
      language === 'hi'
        ? `${config.name}, लाइन ${result.line + 1}: ${result.error}।`
        : `${config.name}, line ${result.line + 1}: ${result.error}.`;
    await speak(formatTsconfigFailure('malformed', language, detail));
    return;
  }
  await speak(use(result));
}

/** "Explain this tsconfig" — the full merged summary. */
export async function explainTsconfig(
  speak: SpeakFn,
  language: TsconfigLanguage = 'en',
): Promise<void> {
  await withSummary(speak, language, (summary) =>
    formatTsconfigExplain(summary, language),
  );
}

/** "Is strict mode on" — headline plus the family, one by one. */
export async function tsconfigStrictStatus(
  speak: SpeakFn,
  language: TsconfigLanguage = 'en',
): Promise<void> {
  await withSummary(speak, language, (summary) =>
    formatTsconfigStrict(summary, language),
  );
}

/** "What target does this compile to". */
export async function tsconfigTargetStatus(
  speak: SpeakFn,
  language: TsconfigLanguage = 'en',
): Promise<void> {
  await withSummary(speak, language, (summary) =>
    formatTsconfigTarget(summary, language),
  );
}
