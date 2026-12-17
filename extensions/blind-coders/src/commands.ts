/**
  * Voice command handlers.
  *
  * Each handler does one editor job and, where it makes sense, reads the
  * result back aloud through the supplied `speak` callback so the user hears
  * what happened. Handlers never touch the Gradium key or the SDK directly —
  * they go through GradiumVoice (gradium.ts).
  *
  * `executeIntent` is the single dispatch point: the live voice path and the
  * "Simulate voice command" path both run through it, so typed testing
  * exercises exactly the code that real speech uses.
  */

import * as vscode from 'vscode';
import { lazyNamespace } from './lazyModule';
import type { Intent } from './parser';
import type { SnippetKind } from './codegen';
import type { TerminalReaderLike } from './terminal';
// Handler/heavy modules load lazily on first use (see
// lazyModule.ts): dispatching "save" must not load GitHub, TDD,
// preview, app-builder and every other handler first.
const codegen = lazyNamespace<typeof import('./codegen')>(() =>
  require('./codegen'),
);
const testResults = lazyNamespace<typeof import('./testResults')>(() =>
  require('./testResults'),
);
const appBuilder = lazyNamespace<typeof import('./appBuilder')>(() =>
  require('./appBuilder'),
);
const previewReader = lazyNamespace<typeof import('./previewReader')>(() =>
  require('./previewReader'),
);
const githubApi = lazyNamespace<typeof import('./githubApi')>(() =>
  require('./githubApi'),
);
const debug = lazyNamespace<typeof import('./debug')>(() =>
  require('./debug'),
);
const edit = lazyNamespace<typeof import('./edit')>(() =>
  require('./edit'),
);
const git = lazyNamespace<typeof import('./git')>(() =>
  require('./git'),
);
const github = lazyNamespace<typeof import('./github')>(() =>
  require('./github'),
);
const tdd = lazyNamespace<typeof import('./tddHandler')>(() =>
  require('./tddHandler'),
);
const understand = lazyNamespace<typeof import('./understand')>(() =>
  require('./understand'),
);
const museReview = lazyNamespace<typeof import('./museReview')>(() =>
  require('./museReview'),
);
const testgen = lazyNamespace<typeof import('./testgenHandler')>(() =>
  require('./testgenHandler'),
);
const pairProgrammer = lazyNamespace<typeof import('./pairProgrammer')>(() =>
  require('./pairProgrammer'),
);
const display = lazyNamespace<typeof import('./display')>(() =>
  require('./display'),
);
const braille = lazyNamespace<typeof import('./braille')>(() =>
  require('./braille'),
);
const sonify = lazyNamespace<typeof import('./sonifyHandlers')>(() =>
  require('./sonifyHandlers'),
);
const symbolHandlers = lazyNamespace<typeof import('./symbolHandlers')>(() =>
  require('./symbolHandlers'),
);
const bookmarkHandlers = lazyNamespace<typeof import('./bookmarkHandlers')>(() =>
  require('./bookmarkHandlers'),
);
const noteHandlers = lazyNamespace<typeof import('./noteHandlers')>(() =>
  require('./noteHandlers'),
);
const fileExplorerHandlers = lazyNamespace<typeof import('./fileExplorerHandlers')>(() =>
  require('./fileExplorerHandlers'),
);
const terminalVoiceHandlers = lazyNamespace<typeof import('./terminalVoiceHandlers')>(() =>
  require('./terminalVoiceHandlers'),
);
const refactorHandlers = lazyNamespace<typeof import('./refactorHandlers')>(() =>
  require('./refactorHandlers'),
);
const testRunnerHandlers = lazyNamespace<typeof import('./testRunnerHandlers')>(() =>
  require('./testRunnerHandlers'),
);
const settingsVoiceHandlers = lazyNamespace<typeof import('./settingsVoiceHandlers')>(() =>
  require('./settingsVoiceHandlers'),
);
const packageVoiceHandlers = lazyNamespace<typeof import('./packageVoiceHandlers')>(() =>
  require('./packageVoiceHandlers'),
);
const docsVoiceHandlers = lazyNamespace<typeof import('./docsVoiceHandlers')>(() =>
  require('./docsVoiceHandlers'),
);
const selectEditHandlers = lazyNamespace<typeof import('./selectEditHandlers')>(() =>
  require('./selectEditHandlers'),
);
const multiCursorHandlers = lazyNamespace<
  typeof import('./multiCursorHandlers')
>(() => require('./multiCursorHandlers'));
const tabVoiceHandlers = lazyNamespace<typeof import('./tabVoiceHandlers')>(() =>
  require('./tabVoiceHandlers'),
);
const aiSelectionHandlers = lazyNamespace<typeof import('./aiSelectionHandlers')>(() =>
  require('./aiSelectionHandlers'),
);
const tutorialHandlers = lazyNamespace<typeof import('./tutorialHandlers')>(() =>
  require('./tutorialHandlers'),
);
const taskVoiceHandlers = lazyNamespace<typeof import('./taskVoiceHandlers')>(() =>
  require('./taskVoiceHandlers'),
);
const workspaceSummaryHandlers = lazyNamespace<
  typeof import('./workspaceSummaryHandlers')
>(() => require('./workspaceSummaryHandlers'));
const foldHandlers = lazyNamespace<typeof import('./foldHandlers')>(() =>
  require('./foldHandlers'),
);
const hoverHandlers = lazyNamespace<typeof import('./hoverHandlers')>(() =>
  require('./hoverHandlers'),
);
const structuralHandlers = lazyNamespace<
  typeof import('./structuralHandlers')
>(() => require('./structuralHandlers'));
const docReadHandlers = lazyNamespace<typeof import('./docReadHandlers')>(
  () => require('./docReadHandlers'),
);
const blameHandlers = lazyNamespace<typeof import('./blameHandlers')>(() =>
  require('./blameHandlers'),
);
const workspaceSearchHandlers = lazyNamespace<
  typeof import('./workspaceSearchHandlers')
>(() => require('./workspaceSearchHandlers'));
const jsonNavHandlers = lazyNamespace<
  typeof import('./jsonNavHandlers')
>(() => require('./jsonNavHandlers'));
const importVoiceHandlers = lazyNamespace<
  typeof import('./importVoiceHandlers')
>(() => require('./importVoiceHandlers'));
const csvTableHandlers = lazyNamespace<
  typeof import('./csvTableHandlers')
>(() => require('./csvTableHandlers'));
const fileFormatHandlers = lazyNamespace<
  typeof import('./fileFormatHandlers')
>(() => require('./fileFormatHandlers'));
const compareHandlers = lazyNamespace<
  typeof import('./compareHandlers')
>(() => require('./compareHandlers'));
const regexHandlers = lazyNamespace<typeof import('./regexHandlers')>(() =>
  require('./regexHandlers'),
);
const colourHandlers = lazyNamespace<typeof import('./colourHandlers')>(
  () => require('./colourHandlers'),
);
const cronHandlers = lazyNamespace<typeof import('./cronHandlers')>(() =>
  require('./cronHandlers'),
);
const sqlHandlers = lazyNamespace<typeof import('./sqlHandlers')>(() =>
  require('./sqlHandlers'),
);
const envHandlers = lazyNamespace<typeof import('./envHandlers')>(() =>
  require('./envHandlers'),
);
const convertHandlers = lazyNamespace<typeof import('./convertHandlers')>(
  () => require('./convertHandlers'),
);
const a11yHandlers = lazyNamespace<typeof import('./a11yHandlers')>(
  () => require('./a11yHandlers'),
);
const keysHandlers = lazyNamespace<typeof import('./keysHandlers')>(() =>
  require('./keysHandlers'),
);
const keyConflictsHandlers = lazyNamespace<
  typeof import('./keyConflictsHandlers')
>(() => require('./keyConflictsHandlers'));
const dockerHandlers = lazyNamespace<typeof import('./dockerHandlers')>(() =>
  require('./dockerHandlers'),
);
const actionsHandlers = lazyNamespace<
  typeof import('./actionsHandlers')
>(() => require('./actionsHandlers'));
const coverageHandlers = lazyNamespace<
  typeof import('./coverageHandlers')
>(() => require('./coverageHandlers'));
const testResultsFileHandlers = lazyNamespace<
  typeof import('./testResultsFileHandlers')
>(() => require('./testResultsFileHandlers'));
const stashHandlers = lazyNamespace<typeof import('./stashHandlers')>(() =>
  require('./stashHandlers'),
);
const licenseHandlers = lazyNamespace<
  typeof import('./licenseHandlers')
>(() => require('./licenseHandlers'));
const gitignoreHandlers = lazyNamespace<
  typeof import('./gitignoreHandlers')
>(() => require('./gitignoreHandlers'));
const gitattributesHandlers = lazyNamespace<
  typeof import('./gitattributesHandlers')
>(() => require('./gitattributesHandlers'));
const codeownersHandlers = lazyNamespace<
  typeof import('./codeownersHandlers')
>(() => require('./codeownersHandlers'));
const issueTemplateHandlers = lazyNamespace<
  typeof import('./issueTemplateHandlers')
>(() => require('./issueTemplateHandlers'));
const mdLinksHandlers = lazyNamespace<
  typeof import('./mdLinksHandlers')
>(() => require('./mdLinksHandlers'));
const changelogHandlers = lazyNamespace<
  typeof import('./changelogHandlers')
>(() => require('./changelogHandlers'));
const terraformHandlers = lazyNamespace<
  typeof import('./terraformHandlers')
>(() => require('./terraformHandlers'));
const pulumiHandlers = lazyNamespace<
  typeof import('./pulumiHandlers')
>(() => require('./pulumiHandlers'));
const packerHandlers = lazyNamespace<
  typeof import('./packerHandlers')
>(() => require('./packerHandlers'));
const k8sHandlers = lazyNamespace<typeof import('./k8sHandlers')>(() =>
  require('./k8sHandlers'),
);
const helmHandlers = lazyNamespace<typeof import('./helmHandlers')>(() =>
  require('./helmHandlers'),
);
const kustomizeHandlers = lazyNamespace<
  typeof import('./kustomizeHandlers')
>(() => require('./kustomizeHandlers'));
const skaffoldHandlers = lazyNamespace<
  typeof import('./skaffoldHandlers')
>(() => require('./skaffoldHandlers'));
const tiltHandlers = lazyNamespace<typeof import('./tiltHandlers')>(() =>
  require('./tiltHandlers'),
);
const daggerHandlers = lazyNamespace<
  typeof import('./daggerHandlers')
>(() => require('./daggerHandlers'));
const intentRepairHandlers = lazyNamespace<
  typeof import('./intentRepairHandlers')
>(() => require('./intentRepairHandlers'));
const listenBudgetHandlers = lazyNamespace<
  typeof import('./listenBudgetHandlers')
>(() => require('./listenBudgetHandlers'));
const workflowPlanHandlers = lazyNamespace<
  typeof import('./workflowPlanHandlers')
>(() => require('./workflowPlanHandlers'));
const complexityHandlers = lazyNamespace<
  typeof import('./complexityHandlers')
>(() => require('./complexityHandlers'));
const apiSurfaceHandlers = lazyNamespace<
  typeof import('./apiSurfaceHandlers')
>(() => require('./apiSurfaceHandlers'));
const testGapHandlers = lazyNamespace<
  typeof import('./testGapHandlers')
>(() => require('./testGapHandlers'));
const envUsageHandlers = lazyNamespace<
  typeof import('./envUsageHandlers')
>(() => require('./envUsageHandlers'));
const testNamesHandlers = lazyNamespace<
  typeof import('./testNamesHandlers')
>(() => require('./testNamesHandlers'));
const lockHealthHandlers = lazyNamespace<
  typeof import('./lockHealthHandlers')
>(() => require('./lockHealthHandlers'));
const errorMemoryHandlers = lazyNamespace<
  typeof import('./errorMemoryHandlers')
>(() => require('./errorMemoryHandlers'));
const diffRiskHandlers = lazyNamespace<
  typeof import('./diffRiskHandlers')
>(() => require('./diffRiskHandlers'));
const whereWasIHandlers = lazyNamespace<
  typeof import('./whereWasIHandlers')
>(() => require('./whereWasIHandlers'));
const releaseNotesHandlers = lazyNamespace<
  typeof import('./releaseNotesHandlers')
>(() => require('./releaseNotesHandlers'));
const hotFilesHandlers = lazyNamespace<
  typeof import('./hotFilesHandlers')
>(() => require('./hotFilesHandlers'));
const whatsNewHandlers = lazyNamespace<
  typeof import('./whatsNewHandlers')
>(() => require('./whatsNewHandlers'));
const nixHandlers = lazyNamespace<typeof import('./nixHandlers')>(() =>
  require('./nixHandlers'),
);
const vagrantHandlers = lazyNamespace<
  typeof import('./vagrantHandlers')
>(() => require('./vagrantHandlers'));
const denoHandlers = lazyNamespace<typeof import('./denoHandlers')>(() =>
  require('./denoHandlers'),
);
const semverHandlers = lazyNamespace<typeof import('./semverHandlers')>(
  () => require('./semverHandlers'),
);
const tsconfigHandlers = lazyNamespace<
  typeof import('./tsconfigHandlers')
>(() => require('./tsconfigHandlers'));
const tokenHandlers = lazyNamespace<typeof import('./tokenHandlers')>(() =>
  require('./tokenHandlers'),
);
const manifestHandlers = lazyNamespace<
  typeof import('./manifestHandlers')
>(() => require('./manifestHandlers'));
const runtimeHandlers = lazyNamespace<
  typeof import('./runtimeHandlers')
>(() => require('./runtimeHandlers'));
const makefileHandlers = lazyNamespace<
  typeof import('./makefileHandlers')
>(() => require('./makefileHandlers'));
const bazelHandlers = lazyNamespace<typeof import('./bazelHandlers')>(() =>
  require('./bazelHandlers'),
);
const cmakeHandlers = lazyNamespace<typeof import('./cmakeHandlers')>(() =>
  require('./cmakeHandlers'),
);
const conanHandlers = lazyNamespace<typeof import('./conanHandlers')>(() =>
  require('./conanHandlers'),
);
const mavenHandlers = lazyNamespace<typeof import('./mavenHandlers')>(() =>
  require('./mavenHandlers'),
);
const airflowHandlers = lazyNamespace<
  typeof import('./airflowHandlers')
>(() => require('./airflowHandlers'));
const gitlabCiHandlers = lazyNamespace<
  typeof import('./gitlabCiHandlers')
>(() => require('./gitlabCiHandlers'));
const precommitHandlers = lazyNamespace<
  typeof import('./precommitHandlers')
>(() => require('./precommitHandlers'));
const circleCiHandlers = lazyNamespace<
  typeof import('./circleCiHandlers')
>(() => require('./circleCiHandlers'));
const ansibleHandlers = lazyNamespace<
  typeof import('./ansibleHandlers')
>(() => require('./ansibleHandlers'));
const dbtHandlers = lazyNamespace<typeof import('./dbtHandlers')>(() =>
  require('./dbtHandlers'),
);
const jenkinsHandlers = lazyNamespace<typeof import('./jenkinsHandlers')>(
  () => require('./jenkinsHandlers'),
);
const azureHandlers = lazyNamespace<typeof import('./azureHandlers')>(() =>
  require('./azureHandlers'),
);
const gradleHandlers = lazyNamespace<typeof import('./gradleHandlers')>(() =>
  require('./gradleHandlers'),
);
const sbtHandlers = lazyNamespace<typeof import('./sbtHandlers')>(() =>
  require('./sbtHandlers'),
);
const editorconfigHandlers = lazyNamespace<
  typeof import('./editorconfigHandlers')
>(() => require('./editorconfigHandlers'));
const pyprojectHandlers = lazyNamespace<
  typeof import('./pyprojectHandlers')
>(() => require('./pyprojectHandlers'));
import type { TutorialStore } from './tutorialHandlers';
import type { BookmarkStore } from './bookmarkHandlers';
import type { NoteStore } from './noteHandlers';
import { formatOfflineMatrix } from './offlineMatrix';
import { detectDataKind } from './jsonNavPure';
import { expandDictation } from './dictatePure';
import {
  displayPath,
  enclosingSymbols,
  formatSelection,
  formatWhereAmI,
  indentOf,
  spellText,
} from './contextPure';
import type { BreadcrumbSymbol } from './contextPure';
const helpModule = lazyNamespace<typeof import('./help')>(() =>
  require('./help'),
);
import {
  edgeError,
  formatErrorList,
  formatErrorStep,
  sortErrors,
  stepError,
} from './errorNavPure';
import { severityFromVscode } from './errorNavPure';
import type { ErrorItem, ErrorStep } from './errorNavPure';
import {
  commandLabel,
  formatSessionRecap,
  formatUndoHistory,
  sessionTracker,
} from './sessionRecap';
import { formatWelcome } from './onboarding';
import {
  readChunkFooter,
  resolveVerbosity,
  unknownCommandMessage,
} from './spoken';
const macrosModule = lazyNamespace<typeof import('./macros')>(() =>
  require('./macros'),
);
import type { Macro, MacroAction } from './macros';
import {
  buildSettingsExport,
  parseSettingsExport,
  DEFAULT_VOICE_SETTINGS,
  VOICE_SETTING_KEYS,
} from './settingsSync';
import type { VoiceSettings } from './settingsSync';

export type SpeakFn = (text: string) => Promise<void>;

/** Hooks for intents that need the voice session (owned by extension.ts). */
export interface IntentHooks {
  onStopListening?: () => void;
  /** Stop speaking now (owned by extension.ts speech queue).
   *  Returns how many utterances were cancelled. */
  onStopSpeaking?: () => number;
  onStartTranslation?: (targetLanguage?: string) => Promise<void>;
  onStopTranslation?: () => void;
  /** Terminal output reader (owned by extension.ts); absent in keyless tests. */
  terminalReader?: TerminalReaderLike;
  onCloneVoice?: () => Promise<void>;
  museSecrets?: vscode.SecretStorage;
  /** GitHub token store (VS Code SecretStorage, owned by extension.ts). */
  githubSecrets?: vscode.SecretStorage;
  /** Prompt for a GitHub token (password input box, owned by extension.ts). */
  onSetGitHubToken?: () => Promise<void>;
  /** Prompt for a Gradium API key (password box, owned by extension.ts). */
  onSetGradiumApiKey?: () => Promise<void>;
  /** Clear the Gradium API key from SecretStorage (owned by extension.ts). */
  onClearGradiumApiKey?: () => Promise<void>;
  /** Fetch override for GitHub calls (tests pass a mock). */
  githubFetch?: typeof fetch;
  /** Start the guided "teach me a command" flow (owned by extension.ts). */
  onTeachCommand?: () => Promise<void>;
  /** Play synthesized sonify tones (owned by extension.ts, AudioPlayer). */
  onPlaySonify?: (pcm: Uint8Array) => void;
  /**
    * Live offline-voice status line for "what works offline" (owned by
    * extension.ts). When absent, the static matrix speaks on its own.
    */
  offlineStatus?: () => Promise<string>;
  /** Bookmark persistence (context.workspaceState, owned by extension.ts). */
  bookmarkStore?: BookmarkStore;
  /** Voice-notes persistence; falls back to bookmarkStore (same
   * workspaceState) when extension.ts does not pass it separately. */
  noteStore?: NoteStore;
  /** Tutorial progress (context.globalState, owned by extension.ts). */
  tutorialStore?: TutorialStore;
  /** Test-history persistence (context.workspaceState, owned by extension.ts). */
  testHistoryStore?: import('./testRunnerHandlers').TestHistoryStore;
  /** Outdated-report runner override; tests supply a fake CLI result. */
  packageOutdatedRunner?: import('./packageVoiceHandlers').OutdatedRunner;
  /** Macro store overrides; when absent the blindCoders.macros setting is used. */
  getMacros?: () => Macro[];
  saveMacros?: (macros: Macro[]) => Promise<void>;
  /** Settings-file sync overrides (file pickers + file IO); when absent
    * the VS Code save/open dialogs and workspace.fs are used. Tests
    * supply these so export/import run without a VS Code window. */
  pickSavePath?: () => Promise<string | undefined>;
  pickOpenPath?: () => Promise<string | undefined>;
  readFileText?: (path: string) => Promise<string>;
  writeFileText?: (path: string, text: string) => Promise<void>;
}

/** Deps for the GitHub handlers: token store + fetch override. */
function githubDeps(hooks: IntentHooks): import('./github').GitHubDeps {
  return {
    secrets: hooks.githubSecrets,
    fetchFn: hooks.githubFetch,
  };
}

/** How many lines of a file one spoken chunk covers. */
const READ_FILE_CHUNK_LINES = 40;

/**
  * Per-file reading position: the 0-based index of the next line to read
  * aloud, keyed by document URI. Set by `readFile` (starts at the top),
  * advanced by each chunk, deleted when the end of the file is reached —
  * so "read file" after finishing restarts from the top.
  */
const readingPositions = new Map<string, number>();

/**
 * Open the best-matching file by (partial, spoken) name and read its
 * path aloud. Matching is fuzzy (see fileExplorer.ts): exact stem
 * first, then prefix/substring/partial/typo matches, with near-equal
 * matches read back as candidates instead of guessed. The opened
 * file is remembered in recent files when a store is supplied.
 */
export async function openFileByName(
  query: string,
  speak: SpeakFn,
  store?: import('./fileExplorerHandlers').FileExplorerStore,
): Promise<void> {
  await fileExplorerHandlers.openFileByFuzzyName(query, speak, store);
}

/** Go to a 1-based line number in the active editor and read that line. */
export async function goToLine(line: number, speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const lineCount = editor.document.lineCount;
  const target = Math.max(1, Math.min(line, lineCount)) - 1;
  const pos = new vscode.Position(target, 0);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(new vscode.Range(pos, pos));
  const text = editor.document.lineAt(target).text || '(blank line)';
  await speak(`Line ${target + 1}: ${text}`);
}

/** Read the line under the cursor aloud. */
export async function readCurrentLine(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const line = editor.selection.active.line + 1;
  const text = editor.document.lineAt(line - 1).text || '(blank line)';
  await speak(`Line ${line}: ${text}`);
}

/** Read the current selection aloud, or the current line if nothing is selected. */
export async function readSelection(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const selected = editor.document.getText(editor.selection);
  if (selected.trim()) {
    await speak(selected);
  } else {
    await readCurrentLine(speak);
  }
}

/** Kind labels contextPure treats as a place you can be "in". */
const BREADCRUMB_KIND_LABELS: Record<number, string> = {
  [vscode.SymbolKind.Module]: 'module',
  [vscode.SymbolKind.Namespace]: 'namespace',
  [vscode.SymbolKind.Package]: 'package',
  [vscode.SymbolKind.Class]: 'class',
  [vscode.SymbolKind.Interface]: 'interface',
  [vscode.SymbolKind.Struct]: 'struct',
  [vscode.SymbolKind.Enum]: 'enum',
  [vscode.SymbolKind.Function]: 'function',
  [vscode.SymbolKind.Method]: 'method',
  [vscode.SymbolKind.Constructor]: 'constructor',
};

function toBreadcrumbSymbol(
  symbol: vscode.DocumentSymbol | vscode.SymbolInformation,
): BreadcrumbSymbol {
  if ('children' in symbol) {
    return {
      name: symbol.name,
      kindLabel: BREADCRUMB_KIND_LABELS[symbol.kind] ?? 'symbol',
      startLine: symbol.range.start.line,
      startCharacter: symbol.range.start.character,
      endLine: symbol.range.end.line,
      endCharacter: symbol.range.end.character,
      children: symbol.children.map(toBreadcrumbSymbol),
    };
  }
  // Flat SymbolInformation (some language servers): no nesting, so
  // only the symbol itself can appear in the breadcrumb.
  const range = symbol.location.range;
  return {
    name: symbol.name,
    kindLabel: BREADCRUMB_KIND_LABELS[symbol.kind] ?? 'symbol',
    startLine: range.start.line,
    startCharacter: range.start.character,
    endLine: range.end.line,
    endCharacter: range.end.character,
    children: [],
  };
}

/**
 * "Where am I?" — the spoken breadcrumb: file (workspace-relative),
 * enclosing class/function chain, line/column, indent level, and
 * errors (this line first, then the file total). The symbol provider
 * is best-effort: a language with no provider still gets file, line,
 * indent and problems, never silence.
 */
export async function whereAmI(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const cursor = editor.selection.active;
  let breadcrumb: { name: string; kindLabel: string }[] = [];
  try {
    const symbols = await vscode.commands.executeCommand<
      (vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined
    >('vscode.executeDocumentSymbolProvider', doc.uri);
    if (symbols) {
      breadcrumb = enclosingSymbols(
        symbols.map(toBreadcrumbSymbol),
        cursor.line,
        cursor.character,
      ).map((s) => ({ name: s.name, kindLabel: s.kindLabel }));
    }
  } catch {
    // No symbol provider for this language — breadcrumb stays empty
    // and the rest of the answer still speaks.
  }
  const diagnostics = vscode.languages.getDiagnostics(doc.uri);
  const onLine = diagnostics.filter(
    (d) => d.range.start.line <= cursor.line && cursor.line <= d.range.end.line,
  );
  const count = (
    list: vscode.Diagnostic[],
    severity: vscode.DiagnosticSeverity,
  ): number => list.filter((d) => d.severity === severity).length;
  const tabSize =
    typeof editor.options.tabSize === 'number'
      ? editor.options.tabSize
      : undefined;
  await speak(
    formatWhereAmI({
      file: displayPath(
        doc.fileName,
        vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
      ),
      line: cursor.line + 1,
      column: cursor.character + 1,
      totalLines: doc.lineCount,
      breadcrumb,
      indent: indentOf(doc.lineAt(cursor.line).text, tabSize),
      errors: count(diagnostics, vscode.DiagnosticSeverity.Error),
      warnings: count(diagnostics, vscode.DiagnosticSeverity.Warning),
      errorsOnLine: count(onLine, vscode.DiagnosticSeverity.Error),
      warningsOnLine: count(onLine, vscode.DiagnosticSeverity.Warning),
      dirty: doc.isDirty,
    }),
  );
}

/** Word at the cursor, or undefined when the cursor is not on a word. */
function wordAtCursor(editor: vscode.TextEditor): string | undefined {
  const range = editor.document.getWordRangeAtPosition(
    editor.selection.active,
  );
  return range ? editor.document.getText(range) : undefined;
}

/**
 * "Spell this word" — the word at the cursor (or the selection, when
 * there is one) spelled character by character, capitals announced.
 * This is how a blind user checks `authToken` vs `auth_token`.
 */
export async function spellCurrentWord(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const selected = editor.document.getText(editor.selection);
  const word = selected.trim() ? selected.trim() : wordAtCursor(editor);
  if (!word) {
    await speak(
      'No word at the cursor. Move onto a word, or select text first.',
    );
    return;
  }
  await speak(spellText(word, word));
}

/**
 * "Read character by character" — selection if there is one, else the
 * current line, spelled out with punctuation and spaces named. The
 * line variant is how you check a line's exact characters (a stray
 * semicolon, a wrong quote) without a screen.
 */
export async function readCharacters(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const selected = editor.document.getText(editor.selection);
  if (selected) {
    await speak(spellText(selected, 'Selection'));
    return;
  }
  const line = editor.selection.active.line;
  const text = editor.document.lineAt(line).text;
  if (!text.trim()) {
    await speak(`Line ${line + 1} is blank.`);
    return;
  }
  await speak(spellText(text, `Line ${line + 1}`));
}

/**
 * "What is selected?" — extent and span of the selection before its
 * text; with nothing selected, says so and names the cursor word.
 * (Read selection reads the text whole; this answers "how much and
 * where", which is the question before delete/replace.)
 */
export async function whatIsSelected(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const selection = editor.selection;
  await speak(
    formatSelection({
      text: editor.document.getText(selection),
      startLine: selection.start.line + 1,
      endLine: selection.end.line + 1,
      selectionCount: editor.selections.length,
      wordAtCursor: wordAtCursor(editor),
      cursorLine: selection.active.line + 1,
    }),
  );
}

/**
  * Read the next chunk of the active file aloud (about 40 lines).
  * `readFile` resets the position to the top first; `continueReading`
  * resumes where the last chunk stopped. Reaching the end announces
  * "end of file" and clears the position, so the next read restarts.
  */
async function readFileChunk(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const total = doc.lineCount;
  const name = doc.fileName.split(/[\\/]/).pop();
  const key = doc.uri.toString();
  if (total === 0) {
    readingPositions.delete(key);
    await speak(`${name} is empty.`);
    return;
  }
  const start = Math.min(readingPositions.get(key) ?? 0, total);
  if (start >= total) {
    readingPositions.delete(key);
    await speak(`End of file. ${name} has ${total} lines.`);
    return;
  }
  const end = Math.min(start + READ_FILE_CHUNK_LINES, total);
  const lines: string[] = [];
  for (let i = start; i < end; i++) {
    lines.push(doc.lineAt(i).text);
  }
  const done = end >= total;
  if (done) {
    readingPositions.delete(key);
  } else {
    readingPositions.set(key, end);
  }
  const footer = readChunkFooter(
    end,
    total,
    resolveVerbosity(
      vscode.workspace.getConfiguration('blindCoders').get('verbosity'),
    ),
  );
  await speak(
    `Reading ${name}, lines ${start + 1} to ${end} of ${total}. ${lines.join('\n')}${footer}`,
  );
}

/** Read the active file aloud from the top, in ~40-line chunks. */
export async function readFile(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  readingPositions.set(editor.document.uri.toString(), 0);
  await readFileChunk(speak);
}

/**
  * Read the next chunk of the active file aloud. With no reading in
  * progress for this file, starts from the top instead of failing.
  */
export async function continueReading(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  if (!readingPositions.has(editor.document.uri.toString())) {
    await readFile(speak);
    return;
  }
  await readFileChunk(speak);
}

/** Read new terminal output aloud (or say there is none / none captured). */
export async function readTerminal(
  speak: SpeakFn,
  reader?: TerminalReaderLike,
): Promise<void> {
  if (!reader) {
    await speak(
      'No terminal output captured yet. Run a command in the terminal first.',
    );
    return;
  }
  await reader.readNew(speak);
}

/** Read all buffered terminal output aloud, verbatim. */
export async function readTerminalAll(
  speak: SpeakFn,
  reader?: TerminalReaderLike,
): Promise<void> {
  if (!reader) {
    await speak(
      'No terminal output captured yet. Run a command in the terminal first.',
    );
    return;
  }
  await reader.readAll(speak);
}

/**
  * "which tests failed and why?" — parse the captured terminal output
  * as test-runner output and speak a structured summary (counts, failing
  * tests, first reason per failure), not a raw dump. Prefers output not
  * yet read aloud; falls back to everything buffered. Marks the
  * snapshot read before speaking, so output arriving while the
  * summary is spoken stays unread for the next ask instead of being
  * silently swallowed by the watermark.
  */
export async function readTestResults(
  speak: SpeakFn,
  reader?: TerminalReaderLike,
  store?: import('./testRunnerHandlers').TestHistoryStore,
): Promise<void> {
  if (!reader) {
    await speak(
      'No terminal output captured yet. Run the tests first, then ask which tests failed.',
    );
    return;
  }
  const unread = reader.unreadLines();
  const lines = unread.length > 0 ? unread : reader.getLines();
  if (lines.length === 0) {
    await speak(
      'No terminal output captured yet. Run the tests first, then ask which tests failed.',
    );
    return;
  }
  const parsed = testResults.parseTestOutput(lines);
  const summary = testResults.formatTestSummary(parsed);
  reader.markAllRead();
  // The summary the user just heard is also the newest history entry,
  // so "test summary history" and "rerun the failed tests" agree
  // with it even when the run was started by hand in the terminal.
  await testRunnerHandlers.recordCapturedSummary(parsed, { store, reader });
  await speak(summary);
}

/**
  * Web preview reader — "read this page".
  *
  * Fetches the URL (spoken, or the `blindCoders.previewUrl` setting when
  * none was spoken), parses the returned HTML into its accessibility
  * structure, and speaks the summary. The fetch is plain Node http/https
  * and the parse is local: no browser, no JavaScript execution. A page
  * that only renders through JavaScript parses as (nearly) empty, and
  * the summary says so.
  */
export type FetchPageHtmlFn = typeof previewReader.fetchPageHtml;

/** Default preview URL from settings ("" when unset). */
export function loadPreviewUrl(): string {
  return (
    vscode.workspace
      .getConfiguration('blindCoders')
      .get<string>('previewUrl', '')
      .trim()
  );
}

function previewFetchErrorMessage(error: import('./previewReader').PreviewFetchError, rawUrl: string): string {
  // A preview URL may carry credentials (http://user:pass@host) —
  // never speak them back in an error.
  const url = githubApi.redactUrlCredentials(rawUrl);
  switch (error.kind) {
    case 'invalidUrl':
      return 'That doesn\'t look like a web address. Say a full address starting with http, like read this page http://localhost:3000.';
    case 'unreachable':
      return `I couldn't reach ${url}. Check the address and that the server is running.`;
    case 'timeout':
      return `The page at ${url} took too long to load.`;
    case 'httpError':
      return `The page returned error ${error.status ?? 'unknown'}.`;
    case 'notHtml':
      return 'That address didn\'t return a web page, so there is nothing to read.';
    case 'tooLarge':
      return 'That page is too big to read aloud.';
    case 'tooManyRedirects':
      return `The page at ${url} redirected too many times.`;
  }
}

export async function readPage(
  url: string | undefined,
  speak: SpeakFn,
  fetchHtml: FetchPageHtmlFn = previewReader.fetchPageHtml,
): Promise<void> {
  const target = (url ?? '').trim() || loadPreviewUrl();
  if (!target) {
    await speak(
      'Which page? Say a URL, like read this page http://localhost:3000, or set blindCoders.previewUrl to your local preview address.',
    );
    return;
  }
  let html: string;
  try {
    html = await fetchHtml(target);
  } catch (error) {
    if (error instanceof previewReader.PreviewFetchError) {
      await speak(previewFetchErrorMessage(error, target));
      return;
    }
    await speak(`I couldn't read ${githubApi.redactUrlCredentials(target)}.`);
    return;
  }
  const page = previewReader.parsePageAccessibility(html, target);
  previewReader.setLastPage(page);
  await speak(previewReader.formatPageSummary(page));
}

/** Read back one section of the last page read ("read the headings"). */
async function readLastPageSection(
  section: 'headings' | 'buttons' | 'links' | 'missingAlt',
  speak: SpeakFn,
): Promise<void> {
  const page = previewReader.getLastPage();
  if (!page) {
    await speak('No page read yet. Say read this page first, then ask again.');
    return;
  }
  switch (section) {
    case 'headings':
      await speak(previewReader.formatHeadings(page));
      return;
    case 'buttons':
      await speak(previewReader.formatButtons(page));
      return;
    case 'links':
      await speak(previewReader.formatLinks(page));
      return;
    case 'missingAlt':
      await speak(previewReader.formatMissingAlt(page));
      return;
  }
}

export async function readPageHeadings(speak: SpeakFn): Promise<void> {
  await readLastPageSection('headings', speak);
}

export async function readPageButtons(speak: SpeakFn): Promise<void> {
  await readLastPageSection('buttons', speak);
}

export async function readPageLinks(speak: SpeakFn): Promise<void> {
  await readLastPageSection('links', speak);
}

export async function readPageMissingAlt(speak: SpeakFn): Promise<void> {
  await readLastPageSection('missingAlt', speak);
}

function toErrorItem(d: vscode.Diagnostic, file?: string): ErrorItem {
  const code =
    typeof d.code === 'object' && d.code !== null
      ? String(d.code.value)
      : d.code !== undefined
        ? String(d.code)
        : undefined;
  return {
    file,
    line: d.range.start.line,
    character: d.range.start.character,
    endLine: d.range.end.line,
    endCharacter: d.range.end.character,
    severity: severityFromVscode(d.severity),
    message: d.message,
    source: d.source,
    code,
  };
}

function fileErrorItems(uri: vscode.Uri): ErrorItem[] {
  return vscode.languages.getDiagnostics(uri).map((d) => toErrorItem(d));
}

/** Read the problems (errors/warnings) in the active file aloud. */
export async function readProblems(speak: SpeakFn): Promise<void> {
  await listErrors('file', speak);
}

/**
 * List problems in the active file, or across the whole workspace
 * (every file VS Code currently has diagnostics for — files never
 * opened or checked by a language server report nothing, which the
 * spoken header does not pretend otherwise about).
 */
export async function listErrors(
  scope: 'file' | 'workspace',
  speak: SpeakFn,
): Promise<void> {
  if (scope === 'workspace') {
    const items: ErrorItem[] = [];
    for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
      if (diagnostics.length === 0) {
        continue;
      }
      const file = vscode.workspace.asRelativePath(uri, false);
      for (const d of diagnostics) {
        items.push(toErrorItem(d, file));
      }
    }
    await speak(formatErrorList(items, { scope: 'workspace' }));
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  await speak(
    formatErrorList(fileErrorItems(editor.document.uri), {
      scope: 'file',
      fileName: displayPath(editor.document.fileName),
    }),
  );
}

/**
 * Last index landed on per file, only to disambiguate several
 * diagnostics sharing one start position; stepping itself is
 * cursor-relative (see stepError), so hand-moving the cursor and
 * then saying "next error" goes from where you actually are.
 */
const errorNav = new Map<string, number>();

async function landOnError(
  editor: vscode.TextEditor,
  step: ErrorStep,
  direction: 1 | -1 | 0,
  speak: SpeakFn,
): Promise<void> {
  const pos = new vscode.Position(step.item.line, step.item.character);
  editor.selection = new vscode.Selection(pos, pos);
  editor.revealRange(
    new vscode.Range(
      pos,
      new vscode.Position(step.item.endLine, step.item.endCharacter),
    ),
  );
  errorNav.set(editor.document.uri.toString(), step.index);
  await speak(formatErrorStep(step, direction));
}

async function moveToDiagnostic(
  direction: 1 | -1 | 'first' | 'last',
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const items = sortErrors(fileErrorItems(editor.document.uri));
  if (items.length === 0) {
    await speak(
      `No problems in ${displayPath(editor.document.fileName)}. Nothing to jump to.`,
    );
    return;
  }
  const cursor = {
    line: editor.selection.active.line,
    character: editor.selection.active.character,
  };
  const step =
    direction === 'first' || direction === 'last'
      ? edgeError(items, direction)
      : stepError(
          items,
          cursor,
          direction,
          errorNav.get(editor.document.uri.toString()),
        );
  if (!step) {
    await speak('No problems in this file.');
    return;
  }
  await landOnError(
    editor,
    step,
    direction === 'first' || direction === 'last' ? 0 : direction,
    speak,
  );
}

/** Jump to the next problem after the cursor and read it aloud. */
export async function nextError(speak: SpeakFn): Promise<void> {
  await moveToDiagnostic(1, speak);
}

/** Jump to the previous problem before the cursor and read it aloud. */
export async function prevError(speak: SpeakFn): Promise<void> {
  await moveToDiagnostic(-1, speak);
}

/** Jump to the first problem in the active file and read it aloud. */
export async function firstError(speak: SpeakFn): Promise<void> {
  await moveToDiagnostic('first', speak);
}

/** Jump to the last problem in the active file and read it aloud. */
export async function lastError(speak: SpeakFn): Promise<void> {
  await moveToDiagnostic('last', speak);
}

/** Jump to a function / class / symbol by spoken name. */
export async function goToSymbol(
  name: string,
  speak: SpeakFn,
  kind?: 'function' | 'class',
): Promise<void> {
  await symbolHandlers.goToNamedSymbol(name, kind, speak);
}

/** Save the active file. */
export async function saveFile(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  await editor.document.save();
  await speak(`Saved ${editor.document.fileName.split(/[\\/]/).pop()}.`);
}

/** Close the active editor. */
export async function closeEditor(speak: SpeakFn): Promise<void> {
  // Through the tab handler, so an unsaved file asks out loud
  // ("say yes to close without saving") instead of popping VS
  // Code's visual Save / Don't Save dialog.
  await tabVoiceHandlers.closeTab(undefined, undefined, speak);
}

/** Show the integrated terminal (creating one if needed). */
export async function showTerminal(speak: SpeakFn): Promise<void> {
  const terminal =
    vscode.window.activeTerminal ?? vscode.window.createTerminal('Blind Coders');
  terminal.show();
  await speak('Terminal open.');
}

/** Toggle the sidebar (file explorer) visibility. */
export async function toggleSidebar(speak: SpeakFn): Promise<void> {
  await vscode.commands.executeCommand(
    'workbench.action.toggleSidebarVisibility',
  );
  await speak('Sidebar toggled.');
}

/** Toggle the bottom panel visibility. */
export async function togglePanel(speak: SpeakFn): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.togglePanel');
  await speak('Panel toggled.');
}

type TaskKind = 'run' | 'test' | 'build';

async function findTask(kind: TaskKind): Promise<vscode.Task | undefined> {
  const tasks = await vscode.tasks.fetchTasks();
  const byName = (re: RegExp) => tasks.find((t) => re.test(t.name));
  if (kind === 'build') {
    return (
      tasks.find((t) => t.group === vscode.TaskGroup.Build) ??
      byName(/build/i)
    );
  }
  if (kind === 'test') {
    return (
      tasks.find((t) => t.group === vscode.TaskGroup.Test) ??
      byName(/test/i)
    );
  }
  return byName(/^(start|dev|run|serve)$/i) ?? byName(/start|dev|serve/i);
}

function shellTask(name: string, command: string): vscode.Task {
  return new vscode.Task(
    { type: 'shell' },
    vscode.TaskScope.Workspace,
    name,
    'blind-coders',
    new vscode.ShellExecution(command),
  );
}

/** Run / test / build the workspace, announcing what started. */
export async function runTask(kind: TaskKind, speak: SpeakFn): Promise<void> {
  if (kind === 'test') {
    sessionTracker.recordTestRun();
  }
  const label = kind === 'run' ? 'run' : kind === 'test' ? 'test' : 'build';
  const existing = await findTask(kind);
  if (existing) {
    await vscode.tasks.executeTask(existing);
    await speak(`Started ${label} task: ${existing.name}.`);
    return;
  }
  if (kind === 'test') {
    await vscode.tasks.executeTask(shellTask('test', 'npm test'));
    await speak('No test task found. Running npm test.');
    return;
  }
  if (kind === 'build') {
    await vscode.tasks.executeTask(shellTask('build', 'npm run build'));
    await speak('No build task found. Running npm run build.');
    return;
  }
  // "run": fall back to executing the active file in the terminal.
  const editor = vscode.window.activeTextEditor;
  const file = editor?.document.fileName ?? '';
  const runner = /\.py$/i.test(file)
    ? 'python'
    : /\.(mjs|cjs|js|ts)$/i.test(file)
      ? 'node'
      : undefined;
  if (editor && runner) {
    const terminal =
      vscode.window.activeTerminal ?? vscode.window.createTerminal('Blind Coders');
    terminal.show();
    terminal.sendText(`${runner} "${file}"`);
    await speak(`Running ${file.split(/[\\/]/).pop()} with ${runner}.`);
    return;
  }
  await speak('No run task found for this workspace.');
}

/**
  * Persistent dictation spell mode ("spell mode on"): while it is on,
  * every dictation is interpreted letter-by-letter until "spell mode
  * off". One-shot spelled dictation ("dictate spell a u t h") does not
  * touch this state.
  */
let dictationSpellMode = false;

export async function setDictationSpellMode(
  enabled: boolean,
  speak: SpeakFn,
): Promise<void> {
  dictationSpellMode = enabled;
  await speak(
    enabled
      ? 'Spell mode on. Dictation will be inserted letter by letter. Say spell mode off to stop.'
      : 'Spell mode off. Dictation is back to whole words.',
  );
}

export async function toggleDictationSpellMode(
  speak: SpeakFn,
): Promise<void> {
  await setDictationSpellMode(!dictationSpellMode, speak);
}

/**
  * Insert dictated text at the cursor. Spoken punctuation and symbol
  * names expand into the characters themselves and case phrases
  * ("camel case user name") convert, via dictatePure.ts; in spell
  * mode the text is joined letter by letter. The expanded text is
  * read back so the user hears exactly what landed.
  */
export async function dictateText(
  text: string,
  speak: SpeakFn,
  options: { spell?: boolean } = {},
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const expanded = expandDictation(text, {
    spellMode: options.spell === true || dictationSpellMode,
  });
  if (!expanded) {
    return;
  }
  await editor.edit((edit) => {
    edit.insert(editor.selection.active, expanded);
  });
  await speak(`Inserted: ${expanded}`);
}

/** Leading whitespace of a line (the base indent generated code aligns to). */
function leadingWhitespace(text: string): string {
  const match = text.match(/^\s*/);
  return match ? match[0] : '';
}

/**
  * Prefix every generated line after the first with the current line's
  * base indent (truly empty lines stay empty), and shift the cursor
  * offset past the indent added on or before the cursor's line.
  */
function applyBaseIndent(
  text: string,
  cursorOffset: number,
  baseIndent: string,
): { text: string; cursorOffset: number } {
  if (!baseIndent) {
    return { text, cursorOffset };
  }
  const lines = text.split('\n');
  const cursorLine = text.slice(0, cursorOffset).split('\n').length - 1;
  let shift = 0;
  const out = lines.map((line, i) => {
    if (i === 0 || line === '') {
      return line;
    }
    if (i <= cursorLine) {
      shift += baseIndent.length;
    }
    return baseIndent + line;
  });
  return { text: out.join('\n'), cursorOffset: cursorOffset + shift };
}

/** Cursor position after inserting `text` at `start`, landing at `cursorOffset`. */
function positionAfterInsert(
  start: vscode.Position,
  text: string,
  cursorOffset: number,
): vscode.Position {
  const before = text.slice(0, cursorOffset);
  const parts = before.split('\n');
  if (parts.length === 1) {
    return new vscode.Position(start.line, start.character + parts[0].length);
  }
  return new vscode.Position(
    start.line + parts.length - 1,
    parts[parts.length - 1].length,
  );
}

/**
  * Generate code from a spoken request and insert it at the cursor.
  * Language comes from the active file (JS/TS first, Python second),
  * indentation matches the current line and the editor's insertSpaces /
  * tabSize settings, and the cursor lands inside the generated body so
  * the user can keep dictating there. The result is read back aloud.
  * When the request cannot be turned into code, it falls back to raw
  * dictation instead of inserting garbage.
  */
export async function generateCodeAtCursor(
  request: string,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const language = codegen.detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  const options = editor.options ?? {};
  const unit = codegen.indentUnit(
    options.insertSpaces !== false,
    typeof options.tabSize === 'number' ? options.tabSize : 2,
  );
  const cursor = editor.selection.active;
  const generated = codegen.generateCode(request, language, unit);
  if (!generated) {
    await editor.edit((edit) => {
      edit.insert(cursor, request);
    });
    await speak(
      `I couldn't turn that into code, so I dictated it instead: ${request}`,
    );
    return;
  }
  const baseIndent = leadingWhitespace(doc.lineAt(cursor.line).text);
  const placed = applyBaseIndent(
    generated.text,
    generated.cursorOffset,
    baseIndent,
  );
  await editor.edit((edit) => {
    edit.insert(cursor, placed.text);
  });
  const newCursor = positionAfterInsert(cursor, placed.text, placed.cursorOffset);
  editor.selection = new vscode.Selection(newCursor, newCursor);
  await speak(`${generated.spoken}. ${placed.text}`);
}

/**
  * Insert a deterministic snippet ("insert a for loop", "insert a React
  * component called user card") at the cursor, indent-aware, with the
  * cursor landing inside the generated body. React components only exist
  * in JavaScript/TypeScript files — in Python the user is told so
  * instead of getting the wrong code.
  */
export async function insertSnippetAtCursor(
  kind: SnippetKind,
  name: string | undefined,
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak('No file is open.');
    return;
  }
  const doc = editor.document;
  const language = codegen.detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  if (kind === 'reactComponent' && language !== 'javascript') {
    await speak(
      'React components are only available in JavaScript or TypeScript files.',
    );
    return;
  }
  const options = editor.options ?? {};
  const unit = codegen.indentUnit(
    options.insertSpaces !== false,
    typeof options.tabSize === 'number' ? options.tabSize : 2,
  );
  const cursor = editor.selection.active;
  const generated = codegen.generateSnippet(kind, name, language, unit);
  if (!generated) {
    await speak("I don't have a snippet for that here.");
    return;
  }
  const baseIndent = leadingWhitespace(doc.lineAt(cursor.line).text);
  const placed = applyBaseIndent(
    generated.text,
    generated.cursorOffset,
    baseIndent,
  );
  await editor.edit((edit) => {
    edit.insert(cursor, placed.text);
  });
  const newCursor = positionAfterInsert(cursor, placed.text, placed.cursorOffset);
  editor.selection = new vscode.Selection(newCursor, newCursor);
  await speak(`${generated.spoken}. ${placed.text}`);
}

/**
  * Speak the snippets available in the active file's language ("list
  * snippets") — Python hears try except and no React component,
  * JavaScript hears try catch and the component. With no file open,
  * both languages are described.
  */
export async function listSnippets(speak: SpeakFn): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(codegen.spokenSnippetList());
    return;
  }
  const doc = editor.document;
  const language = codegen.detectLanguage(
    doc.fileName,
    (doc as { languageId?: string }).languageId,
  );
  await speak(codegen.spokenSnippetList(language));
}

/**
  * User-defined voice commands (macros), persisted in the
  * `blindCoders.macros` setting as JSON so they are editable without voice
  * too. Only macros that pass validation are returned — a hand-edited
  * setting with junk in it is read as if the junk were not there.
  */
export function loadMacros(): Macro[] {
  const raw = vscode.workspace
    .getConfiguration('blindCoders')
    .get<unknown>('macros', []);
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((m): m is Macro => macrosModule.validateMacro(m).ok);
}

/** Persist the whole macro list to the `blindCoders.macros` setting. */
export async function saveMacros(macros: Macro[]): Promise<void> {
  await vscode.workspace
    .getConfiguration('blindCoders')
    .update('macros', macros, vscode.ConfigurationTarget.Global);
}

function getMacros(hooks: IntentHooks): Macro[] {
  return hooks.getMacros?.() ?? loadMacros();
}

async function setMacros(macros: Macro[], hooks: IntentHooks): Promise<void> {
  if (hooks.saveMacros) {
    await hooks.saveMacros(macros);
  } else {
    await saveMacros(macros);
  }
}

/**
  * Settings + macros sync (local file). "Export my settings" writes the
  * macros and the voice settings to a versioned JSON file the user picks;
  * "import my settings" reads one back. No account, no network — the
  * cloud path is documented in docs/PLAN.md, not built here.
  *
  * API keys are never in the file: the Gradium, Gemini, Muse and
  * GitHub secrets (all SecretStorage) stay on this machine, and import
  * ignores any key-like field a hand-edited file claims to carry.
  */

/** Default name for an exported settings file. */
export const SETTINGS_EXPORT_FILE_NAME = 'blind-coders-settings.json';

/** Read the voice settings that travel in a settings file. */
export function readVoiceSettingsForExport(): VoiceSettings {
  const cfg = vscode.workspace.getConfiguration('blindCoders');
  return {
    sourceLanguage: cfg.get<string>(
      'sourceLanguage',
      DEFAULT_VOICE_SETTINGS.sourceLanguage,
    ),
    targetLanguage: cfg.get<string>(
      'targetLanguage',
      DEFAULT_VOICE_SETTINGS.targetLanguage,
    ),
    autoStopOnSilence: cfg.get<boolean>(
      'autoStopOnSilence',
      DEFAULT_VOICE_SETTINGS.autoStopOnSilence,
    ),
    silenceTimeoutMs: cfg.get<number>(
      'silenceTimeoutMs',
      DEFAULT_VOICE_SETTINGS.silenceTimeoutMs,
    ),
    voiceId: cfg.get<string>('voiceId', DEFAULT_VOICE_SETTINGS.voiceId),
    earconsEnabled: cfg.get<boolean>(
      'earconsEnabled',
      DEFAULT_VOICE_SETTINGS.earconsEnabled,
    ),
    offlineFallback: cfg.get<boolean>(
      'offlineFallback',
      DEFAULT_VOICE_SETTINGS.offlineFallback,
    ),
    pushToTalkKey: cfg.get<string>(
      'pushToTalkKey',
      DEFAULT_VOICE_SETTINGS.pushToTalkKey,
    ),
    verbosity: resolveVerbosity(cfg.get('verbosity')),
    speechRate: settingsVoiceHandlers.currentSpeechRate(),
  };
}

/** Write the imported voice settings back to the `blindCoders` settings. */
export async function applyVoiceSettings(
  settings: VoiceSettings,
): Promise<void> {
  const cfg = vscode.workspace.getConfiguration('blindCoders');
  for (const key of VOICE_SETTING_KEYS) {
    await cfg.update(key, settings[key], vscode.ConfigurationTarget.Global);
  }
}

function settingsFileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

async function defaultPickSavePath(): Promise<string | undefined> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const uri = await vscode.window.showSaveDialog({
    defaultUri: folder
      ? vscode.Uri.joinPath(folder.uri, SETTINGS_EXPORT_FILE_NAME)
      : undefined,
    filters: { 'Blind Coders settings': ['json'] },
    saveLabel: 'Export settings',
  });
  return uri?.fsPath;
}

async function defaultPickOpenPath(): Promise<string | undefined> {
  const uris = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { 'Blind Coders settings': ['json'] },
    openLabel: 'Import settings',
  });
  return uris?.[0]?.fsPath;
}

async function defaultReadFileText(filePath: string): Promise<string> {
  const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(filePath));
  return new TextDecoder('utf-8').decode(bytes);
}

async function defaultWriteFileText(
  filePath: string,
  text: string,
): Promise<void> {
  await vscode.workspace.fs.writeFile(
    vscode.Uri.file(filePath),
    new TextEncoder().encode(text),
  );
}

/** "Export my settings": write macros + voice settings to a chosen file. */
export async function exportSettings(
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const filePath = hooks.pickSavePath
    ? await hooks.pickSavePath()
    : await defaultPickSavePath();
  if (!filePath) {
    await speak('Cancelled — nothing was exported.');
    return;
  }
  const macros = getMacros(hooks);
  const text = buildSettingsExport(macros, readVoiceSettingsForExport());
  try {
    if (hooks.writeFileText) {
      await hooks.writeFileText(filePath, text);
    } else {
      await defaultWriteFileText(filePath, text);
    }
  } catch {
    await speak(
      `I could not write to ${settingsFileName(filePath)}. Check the folder is writable and try again.`,
    );
    return;
  }
  await speak(
    `Exported ${macros.length} custom command${macros.length === 1 ? '' : 's'} and your voice settings to ${settingsFileName(filePath)}. Your API keys were not included.`,
  );
}

/**
  * "Import my settings": read a settings file back and apply it. A bad
  * or missing file is spoken as a clear error — never a crash, never a
  * silent half-import: nothing is applied unless the whole file validates.
  */
export async function importSettings(
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const filePath = hooks.pickOpenPath
    ? await hooks.pickOpenPath()
    : await defaultPickOpenPath();
  if (!filePath) {
    await speak('Cancelled — nothing was imported.');
    return;
  }
  let text: string;
  try {
    text = hooks.readFileText
      ? await hooks.readFileText(filePath)
      : await defaultReadFileText(filePath);
  } catch {
    await speak(
      `I could not read ${settingsFileName(filePath)}. Check the file is still there and try again.`,
    );
    return;
  }
  const parsed = parseSettingsExport(text);
  if (!parsed.ok) {
    await speak(`I could not import that file: ${parsed.error}.`);
    return;
  }
  await setMacros(parsed.data.macros, hooks);
  await applyVoiceSettings(parsed.data.settings);
  await speak(
    `Imported ${parsed.data.macros.length} custom command${parsed.data.macros.length === 1 ? '' : 's'} and your voice settings from ${settingsFileName(filePath)}.`,
  );
}

/** Run one macro step: a validated command ID plus its fixed arguments. */
export async function runMacroAction(
  action: MacroAction,
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const args = macrosModule.normalizeActionArgs(action.command, action.args) ?? {};
  const arg = (key: string): string => String(args[key] ?? '');
  switch (action.command) {
    case 'blindCoders.gitCommit':
      await git.gitCommit(arg('message'), speak);
      return;
    case 'blindCoders.gitPush':
      await git.gitPush(speak);
      return;
    case 'blindCoders.gitStatus':
      await git.gitStatus(speak);
      return;
    case 'blindCoders.gitBranch':
      await git.gitBranch(speak);
      return;
    case 'blindCoders.gitCheckout':
      await git.gitCheckout(arg('branch'), speak);
      return;
    case 'blindCoders.openFile':
      await openFileByName(arg('name'), speak, hooks.bookmarkStore);
      return;
    case 'blindCoders.runTests':
      await runTask('test', speak);
      return;
    case 'blindCoders.build':
      await runTask('build', speak);
      return;
    case 'blindCoders.run':
      await runTask('run', speak);
      return;
    case 'blindCoders.readSelection':
      await readSelection(speak);
      return;
    case 'blindCoders.whereAmI':
      await whereAmI(speak);
      return;
    case 'blindCoders.spellWord':
      await spellCurrentWord(speak);
      return;
    case 'blindCoders.readCharacters':
      await readCharacters(speak);
      return;
    case 'blindCoders.whatIsSelected':
      await whatIsSelected(speak);
      return;
    case 'blindCoders.readErrors':
      await readProblems(speak);
      return;
    case 'blindCoders.readTerminal':
      await readTerminal(speak, hooks.terminalReader);
      return;
    case 'blindCoders.readTerminalAll':
      await readTerminalAll(speak, hooks.terminalReader);
      return;
    case 'blindCoders.setBreakpoint':
      await debug.setBreakpointAtCursor(speak);
      return;
    case 'blindCoders.removeBreakpoint':
      await debug.removeBreakpointAtCursor(speak);
      return;
    case 'blindCoders.listBreakpoints':
      await debug.listBreakpoints(speak);
      return;
    case 'blindCoders.startDebugging':
      await debug.startDebugging(speak);
      return;
    case 'blindCoders.stopDebugging':
      await debug.stopDebugging(speak);
      return;
    case 'blindCoders.stepOver':
      await debug.debugStep('over', speak);
      return;
    case 'blindCoders.stepInto':
      await debug.debugStep('into', speak);
      return;
    case 'blindCoders.stepOut':
      await debug.debugStep('out', speak);
      return;
    case 'blindCoders.continueDebugging':
      await debug.debugContinue(speak);
      return;
    case 'blindCoders.evaluateVariable':
      await debug.debugValue(arg('name'), speak);
      return;
    case 'blindCoders.setBreakpointAtLine':
      await debug.setBreakpointAtLine(Number(arg('line')), speak);
      return;
    case 'blindCoders.removeBreakpointAtLine':
      await debug.removeBreakpointAtLine(Number(arg('line')), speak);
      return;
    case 'blindCoders.toggleBreakpoint':
      await debug.toggleBreakpointAtCursor(speak);
      return;
    case 'blindCoders.enableBreakpoint':
      await debug.setBreakpointEnabledAtCursor(true, speak);
      return;
    case 'blindCoders.disableBreakpoint':
      await debug.setBreakpointEnabledAtCursor(false, speak);
      return;
    case 'blindCoders.removeAllBreakpoints':
      await debug.removeAllBreakpoints(speak);
      return;
    case 'blindCoders.pauseDebugging':
      await debug.debugPause(speak);
      return;
    case 'blindCoders.restartDebugging':
      await debug.debugRestart(speak);
      return;
    case 'blindCoders.readCallStack':
      await debug.debugCallStack(speak);
      return;
    case 'blindCoders.readVariables':
      await debug.debugVariables(speak);
      return;
    case 'blindCoders.addWatch':
      await debug.addWatch(arg('expression') || arg('name'), speak);
      return;
    case 'blindCoders.readWatchList':
      await debug.listWatch(speak);
      return;
    case 'blindCoders.removeWatch':
      await debug.removeWatch(arg('target') || arg('name'), speak);
      return;
    case 'blindCoders.clearWatchList':
      await debug.clearWatch(speak);
      return;
    case 'workbench.action.files.save':
      await vscode.commands.executeCommand('workbench.action.files.save');
      await speak('Saved.');
      return;
    case 'workbench.action.closeActiveEditor':
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      await speak('Closed.');
      return;
    case 'workbench.action.terminal.toggleTerminal':
      await vscode.commands.executeCommand(
        'workbench.action.terminal.toggleTerminal',
      );
      await speak('Terminal open.');
      return;
    case 'workbench.action.toggleSidebarVisibility':
      await vscode.commands.executeCommand(
        'workbench.action.toggleSidebarVisibility',
      );
      await speak('Sidebar toggled.');
      return;
    case 'workbench.action.togglePanel':
      await vscode.commands.executeCommand('workbench.action.togglePanel');
      await speak('Panel toggled.');
      return;
    case 'workbench.action.tasks.test':
      await vscode.commands.executeCommand('workbench.action.tasks.test');
      await speak('Started the test task.');
      return;
    case 'workbench.action.tasks.build':
      await vscode.commands.executeCommand('workbench.action.tasks.build');
      await speak('Started the build task.');
      return;
    case 'workbench.action.terminal.sendSequence':
      await vscode.commands.executeCommand(
        'workbench.action.terminal.sendSequence',
        { text: arg('text') },
      );
      return;
    default:
      throw new Error(`"${action.command}" is not a command a macro can run`);
  }
}

/**
  * Run a taught macro's steps in order, with spoken progress
  * ("ship it: committing… pushing… done"). A failing step stops the
  * macro and says which step failed; later steps do not run.
  */
export async function runMacro(
  phrase: string,
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const macro = macrosModule.findMacro(phrase, getMacros(hooks));
  if (!macro) {
    await speak(
      `I don't have a command called "${phrase}". Say "teach me a command" to teach me one.`,
    );
    return;
  }
  const validation = macrosModule.validateMacro(macro);
  if (!validation.ok) {
    await speak(`I can't run "${macro.phrase}": ${validation.error}.`);
    return;
  }
  const steps = macro.actions.length;
  for (let i = 0; i < steps; i++) {
    const action = macro.actions[i];
    await speak(`${macro.phrase}: ${macrosModule.macroActionLabel(action)}…`);
    try {
      await runMacroAction(action, speak, hooks);
    } catch (err) {
      await speak(
        `Stopped at step ${i + 1} of ${steps} (${macrosModule.macroActionLabel(action)}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }
  }
  await speak(`Done — ${macro.phrase}.`);
}

/** Teach a macro in one utterance ("when I say X, do Y"). */
export async function teachMacroFromVoice(
  phrase: string,
  actionsText: string,
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const collision = macrosModule.findMacroCollision(phrase);
  if (collision) {
    await speak(`I can't teach that: ${collision}.`);
    return;
  }
  const macros = getMacros(hooks);
  if (macrosModule.findMacro(phrase, macros)) {
    await speak(
      `You already have a command called "${macrosModule.normalizeMacroPhrase(phrase)}". Say "forget my command ${macrosModule.normalizeMacroPhrase(phrase)}" first.`,
    );
    return;
  }
  const parsed = macrosModule.parseSpokenActions(actionsText);
  if ('error' in parsed) {
    await speak(`I can't teach that: ${parsed.error}.`);
    return;
  }
  const macro: Macro = {
    phrase: macrosModule.normalizeMacroPhrase(phrase),
    actions: parsed.actions,
  };
  const validation = macrosModule.validateMacro(macro);
  if (!validation.ok) {
    await speak(`I can't teach that: ${validation.error}.`);
    return;
  }
  await setMacros([...macros, macro], hooks);
  await speak(
    `Saved. When you say "${macro.phrase}", I will ${macrosModule.describeMacro(macro)}.`,
  );
}

/** Read every saved macro aloud. */
export async function listMacros(speak: SpeakFn, hooks: IntentHooks): Promise<void> {
  const macros = getMacros(hooks);
  if (macros.length === 0) {
    await speak(
      'You have no custom commands yet. Say "teach me a command" to teach me one.',
    );
    return;
  }
  const lines = macros.map((m) => `"${m.phrase}": ${macrosModule.describeMacro(m)}`);
  await speak(
    `You have ${macros.length} custom command${macros.length === 1 ? '' : 's'}: ${lines.join('; ')}.`,
  );
}

/** Remove a taught macro, with spoken confirmation. */
export async function forgetMacro(
  phrase: string,
  speak: SpeakFn,
  hooks: IntentHooks,
): Promise<void> {
  const macros = getMacros(hooks);
  const normalized = macrosModule.normalizeMacroPhrase(phrase);
  const index = macros.findIndex(
    (m) => macrosModule.normalizeMacroPhrase(m.phrase) === normalized,
  );
  if (index < 0) {
    await speak(`I don't have a command called "${normalized}".`);
    return;
  }
  const removed = macros[index];
  await setMacros(macros.filter((_, i) => i !== index), hooks);
  await speak(`Forgot "${removed.phrase}".`);
}

/**
  * Execute a parsed intent. Session-level intents (stop listening,
  * translation) are delegated to hooks owned by extension.ts; everything
  * else runs here.
  */
/**
 * "What works offline" — read the capability matrix aloud, prefixed
 * with the live offline-voice state when the extension provides it.
 * With no hook (tests, or no offline voice) the static matrix speaks
 * on its own.
 */
export async function offlineStatus(
  speak: SpeakFn,
  hooks: IntentHooks = {},
): Promise<void> {
  const live = await hooks.offlineStatus?.();
  await speak(
    live ? `${live} ${formatOfflineMatrix()}` : formatOfflineMatrix(),
  );
}

/** Base name of a file path, for spoken messages. */
function baseName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

/** "What did I do" — speak the in-memory session recap. */
export async function sessionRecap(speak: SpeakFn): Promise<void> {
  await speak(formatSessionRecap(sessionTracker.snapshot()));
}

/** "Undo history" — speak recent undo/redo actions this session. */
export async function undoHistory(speak: SpeakFn): Promise<void> {
  await speak(formatUndoHistory(sessionTracker.snapshot()));
}

/** "Repeat that" — re-speak the last announcement, verbatim. */
export async function repeatLastAnnouncement(speak: SpeakFn): Promise<void> {
  const last = sessionTracker.lastAnnouncement();
  await speak(
    last ??
      'Nothing to repeat yet. I have not announced anything this session.',
  );
}

/**
 * Editor undo/redo by voice, spoken with where it landed. VS Code's
 * undo is silent and a no-op when there is nothing to undo, so the
 * document version is compared before/after: unchanged means nothing
 * happened, and the user is told so instead of hearing a false "undid".
 */
async function undoRedoEdit(
  kind: 'undo' | 'redo',
  speak: SpeakFn,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(
      `No file is open, so there is nothing to ${kind}. Open a file first.`,
    );
    return;
  }
  const name = baseName(editor.document.fileName);
  const before = editor.document.version;
  // Voice focus may be in the terminal/sidebar, where undo is a no-op;
  // bring the editor forward first so undo acts on the file.
  await vscode.commands.executeCommand(
    'workbench.action.focusActiveEditorGroup',
  );
  await vscode.commands.executeCommand(kind);
  const after = editor.document.version;
  if (typeof before === 'number' && typeof after === 'number' && before === after) {
    await speak(`Nothing to ${kind} in ${name}.`);
    return;
  }
  const lineCount = editor.document.lineCount;
  const line = Math.min(
    editor.selection.active.line,
    Math.max(0, (typeof lineCount === 'number' ? lineCount : 1) - 1),
  );
  let text = '';
  try {
    text = editor.document.lineAt(line).text.trim().slice(0, 80);
  } catch {
    text = '';
  }
  const detail = text ? `line ${line + 1}: ${text}` : `line ${line + 1}`;
  sessionTracker.recordUndoRedo(kind, name, detail);
  await speak(
    `${kind === 'undo' ? 'Undid' : 'Redid'} the last change in ${name}, ${detail}.`,
  );
}

export async function undoEdit(speak: SpeakFn): Promise<void> {
  await undoRedoEdit('undo', speak);
}

export async function redoEdit(speak: SpeakFn): Promise<void> {
  await undoRedoEdit('redo', speak);
}

/** Meta queries about the session itself are not counted as commands. */
const UNTRACKED_INTENTS = new Set([
  'unknown',
  'sessionRecap',
  'undoHistory',
  'repeatAnnouncement',
  // The briefing reports the last command, so it must not
  // record itself as that command.
  'whereWasI',
  'openRightNow',
  'needsAttention',
]);

/** Intents that start a test run (for the recap's test count). */
const TEST_INTENTS = new Set(['tddTestFunction', 'tddRunAndFix']);

/** Intents that edit the active file (for the recap's edited list). */
const EDITING_INTENTS = new Set([
  'dictate',
  'generateCode',
  'confirmRename',
  'formatDocument',
  'formatSelection',
  'organizeImports',
  'confirmQuickFix',
  'extractFunction',
  'replace',
  'confirmReplace',
  'insertSnippet',
  'confirmFix',
  'confirmAiPreview',
  'confirmFileFormatConversion',
  'tddConfirmFix',
  'undoEdit',
  'redoEdit',
]);

/**
 * Single dispatch point, with session tracking around it: every voice
 * command, test run, edit and announcement is recorded in memory so
 * "what did I do", "undo history" and "repeat that" can answer. The
 * announcement wrapper records what handlers speak (except a repeat,
 * which must not overwrite the thing being repeated).
 */
export async function executeIntent(
  intent: Intent,
  speak: SpeakFn,
  hooks: IntentHooks = {},
): Promise<void> {
  if (!UNTRACKED_INTENTS.has(intent.type)) {
    sessionTracker.recordCommand(commandLabel(intent));
  }
  if (TEST_INTENTS.has(intent.type)) {
    sessionTracker.recordTestRun();
  }
  const recordingSpeak: SpeakFn = async (text) => {
    if (intent.type !== 'repeatAnnouncement') {
      sessionTracker.recordAnnouncement(text);
    }
    await speak(text);
  };
  await executeIntentInner(intent, recordingSpeak, hooks);
  // Guided-tutorial practice: saying the current lesson's practice
  // phrase (in any language — matched by intent) marks it done and
  // says so, after the command's own readback. Never advances the
  // lesson; "next lesson" stays the user's call.
  await tutorialHandlers.noteTutorialPractice(
    intent.type,
    recordingSpeak,
    hooks.tutorialStore,
  );
  const editor = vscode.window.activeTextEditor;
  if (editor && EDITING_INTENTS.has(intent.type)) {
    sessionTracker.recordFileEdited(baseName(editor.document.fileName));
  }
  if (editor && intent.type === 'save') {
    sessionTracker.recordFileSaved(baseName(editor.document.fileName));
  }
}

async function executeIntentInner(
  intent: Intent,
  speak: SpeakFn,
  hooks: IntentHooks = {},
): Promise<void> {
  switch (intent.type) {
    case 'openFile':
      await openFileByName(intent.name, speak, hooks.bookmarkStore);
      return;
    case 'listFiles':
      // "List files" is the explorer view: folders and files, so
      // the user hears where they can go next. "List folders"
      // narrows to folders only.
      await fileExplorerHandlers.listEntries(speak, {
        folder: intent.folder,
        here: intent.here,
      });
      return;
    case 'listFolders':
      await fileExplorerHandlers.listEntries(speak, {
        folder: intent.folder,
        here: intent.here,
        only: 'folders',
      });
      return;
    case 'recentFiles':
      await fileExplorerHandlers.listRecentFiles(speak, hooks.bookmarkStore);
      return;
    case 'openRecentFile':
      await fileExplorerHandlers.openRecentFile(speak, hooks.bookmarkStore);
      return;
    case 'createFile':
      await fileExplorerHandlers.createFile(intent.name, speak);
      return;
    case 'renameFile':
      await fileExplorerHandlers.renameFile(intent.name, intent.newName, speak);
      return;
    case 'deleteFile':
      await fileExplorerHandlers.deleteFile(intent.name, intent.folder, speak);
      return;
    case 'confirmFileOperation':
      await fileExplorerHandlers.confirmFileOperation(speak, hooks.bookmarkStore);
      return;
    case 'cancelFileOperation':
      await fileExplorerHandlers.cancelFileOperation(speak);
      return;
    case 'goToLine':
      await goToLine(intent.line, speak);
      return;
    case 'goToSymbol':
      await goToSymbol(intent.name, speak, intent.kind);
      return;
    case 'readLine':
      await readCurrentLine(speak);
      return;
    case 'readSelection':
      await readSelection(speak);
      return;
    case 'whereAmI':
      await whereAmI(speak);
      return;
    case 'spellWord':
      await spellCurrentWord(speak);
      return;
    case 'readCharacters':
      await readCharacters(speak);
      return;
    case 'whatIsSelected':
      await whatIsSelected(speak);
      return;
    case 'readFile':
      await readFile(speak);
      return;
    case 'continueReading':
      await continueReading(speak);
      return;
    case 'readTerminal':
      await readTerminal(speak, hooks.terminalReader);
      return;
    case 'readTerminalAll':
      await readTerminalAll(speak, hooks.terminalReader);
      return;
    case 'runTerminalCommand':
      await terminalVoiceHandlers.runTerminalCommand(intent.command, speak);
      return;
    case 'confirmTerminalCommand':
      await terminalVoiceHandlers.confirmTerminalCommand(speak);
      return;
    case 'cancelTerminalCommand':
      await terminalVoiceHandlers.cancelTerminalCommand(speak);
      return;
    case 'listTerminals':
      await terminalVoiceHandlers.listTerminals(speak);
      return;
    case 'readLastTerminalOutput':
      await terminalVoiceHandlers.readLastTerminalOutput(
        speak,
        hooks.terminalReader,
      );
      return;
    case 'killTerminal':
      await terminalVoiceHandlers.killTerminal(
        { name: intent.name, index: intent.index },
        speak,
      );
      return;
    case 'confirmKillTerminal':
      await terminalVoiceHandlers.confirmKillTerminal(speak);
      return;
    case 'cancelKillTerminal':
      await terminalVoiceHandlers.cancelKillTerminal(speak);
      return;
    case 'readTestResults':
      await readTestResults(speak, hooks.terminalReader, hooks.testHistoryStore);
      return;
    case 'runTestsInFile':
      await testRunnerHandlers.runTestsInFile(intent.file, speak, {
        store: hooks.testHistoryStore,
        reader: hooks.terminalReader,
      });
      return;
    case 'runSingleTest':
      await testRunnerHandlers.runSingleTest(intent.name, intent.file, speak, {
        store: hooks.testHistoryStore,
        reader: hooks.terminalReader,
      });
      return;
    case 'rerunFailedTests':
      await testRunnerHandlers.rerunFailedTests(speak, {
        store: hooks.testHistoryStore,
        reader: hooks.terminalReader,
      });
      return;
    case 'testSummaryHistory':
      await testRunnerHandlers.testSummaryHistory(speak, {
        store: hooks.testHistoryStore,
        reader: hooks.terminalReader,
      });
      return;
    case 'confirmTestCommand':
      await testRunnerHandlers.confirmTestCommand(speak, {
        store: hooks.testHistoryStore,
        reader: hooks.terminalReader,
      });
      return;
    case 'cancelTestCommand':
      await testRunnerHandlers.cancelTestCommand(speak);
      return;
    case 'readPage':
      await readPage(intent.url, speak);
      return;
    case 'readPageHeadings':
      await readPageHeadings(speak);
      return;
    case 'readPageButtons':
      await readPageButtons(speak);
      return;
    case 'readPageLinks':
      await readPageLinks(speak);
      return;
    case 'readPageMissingAlt':
      await readPageMissingAlt(speak);
      return;
    case 'readProblems':
      await readProblems(speak);
      return;
    case 'listErrors':
      await listErrors(intent.scope, speak);
      return;
    case 'nextError':
      await nextError(speak);
      return;
    case 'prevError':
      await prevError(speak);
      return;
    case 'firstError':
      await firstError(speak);
      return;
    case 'lastError':
      await lastError(speak);
      return;
    case 'run':
      await runTask('run', speak);
      return;
    case 'runTests':
      await runTask('test', speak);
      return;
    case 'tddTestFunction':
      await tdd.testThisFunction(speak);
      return;
    case 'tddRunAndFix':
      await tdd.runTestsAndFix(speak);
      return;
    case 'tddFixFailure':
      await tdd.fixThisFailure(speak, hooks);
      return;
    case 'tddConfirmFix':
      await tdd.confirmTddFix(speak);
      return;
    case 'tddCancelFix':
      await tdd.cancelTddFix(speak);
      return;
    case 'build':
      await taskVoiceHandlers.runBuildTask(speak);
      return;
    case 'listTasks':
      await taskVoiceHandlers.listTasks(speak);
      return;
    case 'runNamedTask':
      await taskVoiceHandlers.runNamedTask(intent.name, intent.kind, speak);
      return;
    case 'confirmRunTask':
      await taskVoiceHandlers.confirmRunTask(speak);
      return;
    case 'cancelRunTask':
      await taskVoiceHandlers.cancelRunTask(speak);
      return;
    case 'stopTask':
      await taskVoiceHandlers.stopTask(intent.name, speak);
      return;
    case 'save':
      await saveFile(speak);
      return;
    case 'closeEditor':
      await closeEditor(speak);
      return;
    case 'listOpenTabs':
      await tabVoiceHandlers.listOpenTabs(speak);
      return;
    case 'switchTab':
      await tabVoiceHandlers.switchTab(intent.name, intent.index, speak);
      return;
    case 'nextTab':
      await tabVoiceHandlers.stepTab('next', speak);
      return;
    case 'prevTab':
      await tabVoiceHandlers.stepTab('previous', speak);
      return;
    case 'closeTab':
      await tabVoiceHandlers.closeTab(intent.name, intent.index, speak);
      return;
    case 'confirmCloseTab':
      await tabVoiceHandlers.confirmCloseTab(speak);
      return;
    case 'cancelCloseTab':
      await tabVoiceHandlers.cancelCloseTab(speak);
      return;
    case 'splitEditor':
      await tabVoiceHandlers.splitEditor(intent.direction, speak);
      return;
    case 'focusOtherGroup':
      await tabVoiceHandlers.focusOtherGroup(speak);
      return;
    case 'showTerminal':
      await showTerminal(speak);
      return;
    case 'toggleSidebar':
      await toggleSidebar(speak);
      return;
    case 'togglePanel':
      await togglePanel(speak);
      return;
    case 'dictate':
      await dictateText(intent.text, speak, { spell: intent.spell });
      return;
    case 'setDictationSpellMode':
      await setDictationSpellMode(intent.enabled, speak);
      return;
    case 'generateCode':
      await generateCodeAtCursor(intent.request, speak);
      return;
    case 'renameSymbol':
      await refactorHandlers.renameSymbol(
        intent.newName,
        speak,
        intent.expectedOldName,
      );
      return;
    case 'confirmRename':
      await refactorHandlers.confirmRename(speak);
      return;
    case 'cancelRename':
      await refactorHandlers.cancelRename(speak);
      return;
    case 'formatDocument':
      await refactorHandlers.formatDocument(speak);
      return;
    case 'formatSelection':
      await refactorHandlers.formatSelection(speak);
      return;
    case 'organizeImports':
      await refactorHandlers.organizeImports(speak);
      return;
    case 'listQuickFixes':
      await refactorHandlers.listQuickFixes(speak);
      return;
    case 'applyQuickFix':
      await refactorHandlers.applyQuickFix(intent.choice, speak);
      return;
    case 'confirmQuickFix':
      await refactorHandlers.confirmQuickFix(speak);
      return;
    case 'cancelQuickFix':
      await refactorHandlers.cancelQuickFix(speak);
      return;
    case 'extractFunction':
      await edit.extractFunction(speak, intent.name);
      return;
    case 'findAll':
      await edit.findAll(intent.text, intent.scope, speak);
      return;
    case 'nextMatch':
      await edit.nextMatch(speak);
      return;
    case 'prevMatch':
      await edit.prevMatch(speak);
      return;
    case 'firstMatch':
      await edit.firstMatch(speak);
      return;
    case 'lastMatch':
      await edit.lastMatch(speak);
      return;
    case 'countMatches':
      await edit.countMatches(intent.text, intent.scope, speak);
      return;
    case 'searchWorkspace':
      await workspaceSearchHandlers.searchWorkspace(
        intent.text,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'goToSearchResult':
      await workspaceSearchHandlers.goToSearchResult(
        intent.edge
          ? { kind: intent.edge }
          : { kind: 'number', number: intent.number ?? 1 },
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'nextSearchResult':
      await workspaceSearchHandlers.nextSearchResult(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'prevSearchResult':
      await workspaceSearchHandlers.prevSearchResult(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listDataKeys':
      await jsonNavHandlers.listDataKeys(speak, intent.language ?? 'en');
      return;
    case 'goToDataKey':
      await jsonNavHandlers.goToDataKey(
        intent.name,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'dataKeyValue': {
      // "What is the value of count" is the debugger's phrase in a
      // code file and a key ask in JSON/YAML; the open file decides,
      // so neither family hijacks the other. Only "value of this
      // key" (no name) is always a key ask.
      const editor = vscode.window.activeTextEditor;
      const inDataFile =
        editor !== undefined &&
        detectDataKind(editor.document.fileName, editor.document.languageId) !==
          undefined;
      if (intent.name && !inDataFile) {
        await debug.debugValue(intent.name, speak);
      } else {
        await jsonNavHandlers.dataKeyValue(
          intent.name,
          speak,
          intent.language ?? 'en',
        );
      }
      return;
    }
    case 'dataWhereAmI':
      await jsonNavHandlers.dataWhereAmI(speak, intent.language ?? 'en');
      return;
    case 'nextDataKey':
      await jsonNavHandlers.stepToDataKey(
        'next',
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'prevDataKey':
      await jsonNavHandlers.stepToDataKey(
        'previous',
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'replace':
      if (intent.scope === 'workspace') {
        await edit.replaceInWorkspace(intent.from, intent.to, speak);
      } else {
        await edit.replaceInFile(intent.from, intent.to, speak);
      }
      return;
    case 'confirmReplace':
      await edit.confirmReplace(speak);
      return;
    case 'cancelReplace':
      await edit.cancelReplace(speak);
      return;
    case 'selectLines':
      await edit.selectLines(intent.direction, intent.count, speak);
      return;
    case 'selectOccurrences':
      if (intent.text) {
        await edit.selectAllOccurrences(intent.text, speak);
      } else {
        await multiCursorHandlers.selectAllOccurrencesAtCursor(speak);
      }
      return;
    case 'addCursor':
      await multiCursorHandlers.addCursor(intent.direction, speak);
      return;
    case 'cursorCount':
      await multiCursorHandlers.cursorCount(speak);
      return;
    case 'collapseCursors':
      await multiCursorHandlers.collapseCursors(speak);
      return;
    case 'insertSnippet':
      await insertSnippetAtCursor(intent.kind, intent.name, speak);
      return;
    case 'listSnippets':
      await listSnippets(speak);
      return;
    case 'buildApp':
      await appBuilder.buildApp(intent.template, speak, hooks.museSecrets);
      return;
    case 'describeLastBuild':
      await appBuilder.describeLastBuild(speak);
      return;
    case 'confirmAppBuild':
      await appBuilder.confirmAppBuild(speak);
      return;
    case 'cancelAppBuild':
      await appBuilder.cancelAppBuild(speak);
      return;
    case 'setBreakpoint':
      await debug.setBreakpointAtCursor(speak);
      return;
    case 'removeBreakpoint':
      await debug.removeBreakpointAtCursor(speak);
      return;
    case 'listBreakpoints':
      await debug.listBreakpoints(speak);
      return;
    case 'setConditionalBreakpoint':
      await debug.setConditionalBreakpointAtCursor(intent.condition, speak);
      return;
    case 'listConditionalBreakpoints':
      await debug.listConditionalBreakpoints(speak);
      return;
    case 'removeBreakpointCondition':
      await debug.removeBreakpointConditionAtCursor(speak);
      return;
    case 'startDebugging':
      await debug.startDebugging(speak);
      return;
    case 'debugStep':
      await debug.debugStep(intent.step, speak);
      return;
    case 'debugContinue':
      await debug.debugContinue(speak);
      return;
    case 'debugValue':
      await debug.debugValue(intent.name, speak);
      return;
    case 'stopDebugging':
      await debug.stopDebugging(speak);
      return;
    case 'setBreakpointAtLine':
      await debug.setBreakpointAtLine(intent.line, speak);
      return;
    case 'removeBreakpointAtLine':
      await debug.removeBreakpointAtLine(intent.line, speak);
      return;
    case 'toggleBreakpoint':
      await debug.toggleBreakpointAtCursor(speak);
      return;
    case 'enableBreakpoint':
      await debug.setBreakpointEnabledAtCursor(true, speak);
      return;
    case 'disableBreakpoint':
      await debug.setBreakpointEnabledAtCursor(false, speak);
      return;
    case 'removeAllBreakpoints':
      await debug.removeAllBreakpoints(speak);
      return;
    case 'debugPause':
      await debug.debugPause(speak);
      return;
    case 'debugRestart':
      await debug.debugRestart(speak);
      return;
    case 'debugCallStack':
      await debug.debugCallStack(speak);
      return;
    case 'debugVariables':
      await debug.debugVariables(speak);
      return;
    case 'addWatch':
      await debug.addWatch(intent.expression, speak);
      return;
    case 'listWatch':
      await debug.listWatch(speak);
      return;
    case 'removeWatch':
      await debug.removeWatch(intent.target, speak);
      return;
    case 'clearWatch':
      await debug.clearWatch(speak);
      return;
    case 'gitStatus':
      await git.gitStatus(speak);
      return;
    case 'gitCommit':
      await git.gitCommit(intent.message, speak);
      return;
    case 'gitPush':
      await git.gitPush(speak);
      return;
    case 'gitCheckout':
      await git.gitCheckout(intent.branch, speak);
      return;
    case 'gitBranch':
      await git.gitBranch(speak);
      return;
    case 'gitStatusDetailed':
      await git.gitStatusDetailed(speak);
      return;
    case 'gitDiffSummary':
      await git.gitDiffSummary(speak);
      return;
    case 'gitLastCommits':
      await git.gitLastCommits(intent.count, speak);
      return;
    case 'gitListBranches':
      await git.gitListBranches(speak);
      return;
    case 'gitStashList':
      await stashHandlers.listStashes(
        speak,
        intent.language ?? 'en',
        intent.countOnly ?? false,
      );
      return;
    case 'gitStashShow':
      await stashHandlers.showStash(
        speak,
        intent.index,
        intent.language ?? 'en',
      );
      return;
    case 'gitStashRefused':
      await stashHandlers.refuseStashMutation(
        speak,
        intent.action,
        intent.language ?? 'en',
      );
      return;
    case 'gitBlame':
      if (intent.scope === 'function') {
        await blameHandlers.blameThisFunction(speak, intent.language ?? 'en');
      } else {
        await blameHandlers.blameThisLine(
          speak,
          intent.language ?? 'en',
          intent.when ?? false,
        );
      }
      return;
    case 'gitConfirmCheckout':
      await git.gitConfirmCheckout(speak);
      return;
    case 'gitCancelCheckout':
      await git.gitCancelCheckout(speak);
      return;
    case 'fileOutline':
      await symbolHandlers.spokenFileOutline(speak);
      return;
    case 'listFunctions':
      await symbolHandlers.listSymbols('function', speak);
      return;
    case 'listClasses':
      await symbolHandlers.listSymbols('class', speak);
      return;
    case 'nextFunction':
      await symbolHandlers.stepSymbol('function', 1, speak);
      return;
    case 'prevFunction':
      await symbolHandlers.stepSymbol('function', -1, speak);
      return;
    case 'nextClass':
      await symbolHandlers.stepSymbol('class', 1, speak);
      return;
    case 'prevClass':
      await symbolHandlers.stepSymbol('class', -1, speak);
      return;
    case 'explainFunction':
      await understand.explainFunction(speak);
      return;
    case 'generateTests':
      await testgen.generateTestsForFunction(speak, hooks.museSecrets, false);
      return;
    case 'generateTestsWithMuse':
      await testgen.generateTestsForFunction(speak, hooks.museSecrets, true);
      return;
    case 'sonifyFile':
      await sonify.sonifyFileStructure(speak, hooks.onPlaySonify);
      return;
    case 'describeFileStructure':
      await sonify.describeFileStructure(speak);
      return;
    case 'nextSonifiedFunction':
      await sonify.nextSonifiedFunction(speak);
      return;
    case 'prevSonifiedFunction':
      await sonify.prevSonifiedFunction(speak);
      return;
    case 'findUsages':
      await understand.findUsages(intent.name, speak);
      return;
    case 'readHover':
      await hoverHandlers.readHover(speak, intent.language ?? 'en');
      return;
    case 'goToDefinition':
      await hoverHandlers.goToDefinition(
        intent.name,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'peekDefinition':
      await hoverHandlers.peekDefinition(
        intent.name,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'findReferences':
      await hoverHandlers.findReferences(
        intent.name,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'goToMatchingBracket':
      await structuralHandlers.goToMatchingBracket(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'selectInsidePair':
      await structuralHandlers.selectInsidePair(
        intent.pair,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'selectIncludingPair':
      await structuralHandlers.selectIncludingPair(
        intent.pair,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'expandSelection':
      await structuralHandlers.expandSelection(speak, intent.language ?? 'en');
      return;
    case 'shrinkSelection':
      await structuralHandlers.shrinkSelection(speak, intent.language ?? 'en');
      return;
    case 'readParagraph':
      await docReadHandlers.readParagraph(
        intent.direction,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'readSentence':
      await docReadHandlers.readSentence(
        intent.direction,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listImports':
      await importVoiceHandlers.listImports(speak, intent.language ?? 'en');
      return;
    case 'goToImport':
      await importVoiceHandlers.goToImport(
        intent.name,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'checkUnusedImports':
      await importVoiceHandlers.checkUnusedImports(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'fileIndentationInfo':
      await fileFormatHandlers.indentationInfo(speak, intent.language ?? 'en');
      return;
    case 'fileLineEndingsInfo':
      await fileFormatHandlers.lineEndingsInfo(speak, intent.language ?? 'en');
      return;
    case 'fileInfo':
      await fileFormatHandlers.fileInfo(speak, intent.language ?? 'en');
      return;
    case 'convertFileFormat':
      await fileFormatHandlers.proposeConversion(
        intent.conversion,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'confirmFileFormatConversion':
      await fileFormatHandlers.confirmConversion(speak, intent.language ?? 'en');
      return;
    case 'cancelFileFormatConversion':
      await fileFormatHandlers.cancelConversion(speak, intent.language ?? 'en');
      return;
    case 'compareWithClipboard':
      await compareHandlers.compareWithClipboard(speak, intent.language ?? 'en');
      return;
    case 'compareWithOpenFile':
      await compareHandlers.compareWithOpenFile(
        intent.name,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'colourAtCursor':
      await colourHandlers.describeColourAtCursor(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'stepDifference':
      await compareHandlers.stepDifference(
        intent.direction,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'colourContrast':
      await colourHandlers.contrastWithWhiteOrBlack(
        intent.against,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainRegex':
      await regexHandlers.explainRegex(
        speak,
        intent.language ?? 'en',
        intent.pattern,
      );
      return;
    case 'testRegex':
      await regexHandlers.testRegex(
        speak,
        intent.language ?? 'en',
        intent.sample,
        intent.pattern,
      );
      return;
    case 'colourContrastBetween':
      await colourHandlers.contrastBetween(
        intent.first,
        intent.second,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listColoursInFile':
      await colourHandlers.listColoursInFile(speak, intent.language ?? 'en');
      return;
    case 'explainVersionRange':
      await semverHandlers.explainVersionRange(
        speak,
        intent.language ?? 'en',
        intent.range,
      );
      return;
    case 'checkVersionRange':
      await semverHandlers.checkVersionRange(
        speak,
        intent.version,
        intent.language ?? 'en',
        intent.range,
      );
      return;
    case 'latestAllowedVersion':
      await semverHandlers.latestAllowedVersion(
        speak,
        intent.language ?? 'en',
        intent.range,
      );
      return;
    case 'explainGoModule':
      await manifestHandlers.explainGoModule(speak, intent.language ?? 'en');
      return;
    case 'goVersionNeeded':
      await manifestHandlers.goVersionNeeded(speak, intent.language ?? 'en');
      return;
    case 'listGoDependencies':
      await manifestHandlers.listGoDependencies(speak, intent.language ?? 'en');
      return;
    case 'explainPyproject':
      await pyprojectHandlers.explainPyproject(speak, intent.language ?? 'en');
      return;
    case 'explainTsconfig':
      await tsconfigHandlers.explainTsconfig(speak, intent.language ?? 'en');
      return;
    case 'tsconfigStrict':
      await tsconfigHandlers.tsconfigStrictStatus(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainCargoFile':
      await manifestHandlers.explainCargoFile(speak, intent.language ?? 'en');
      return;
    case 'cargoVersionNeeded':
      await manifestHandlers.cargoVersionNeeded(speak, intent.language ?? 'en');
      return;
    case 'pythonVersionNeeded':
      await pyprojectHandlers.pythonVersionNeeded(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listRustDependencies':
      await manifestHandlers.listRustDependencies(speak, intent.language ?? 'en');
      return;
    case 'nodeVersionNeeded':
      await runtimeHandlers.nodeVersionNeeded(speak, intent.language ?? 'en');
      return;
    case 'runtimeVersionsNeeded':
      await runtimeHandlers.runtimeVersionsNeeded(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'pinnedPythonVersion':
      await runtimeHandlers.pinnedPythonVersion(speak, intent.language ?? 'en');
      return;
    case 'explainMakefile':
      await makefileHandlers.explainMakefile(speak, intent.language ?? 'en');
      return;
    case 'listMakefileTargets':
      await makefileHandlers.listMakefileTargets(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainMakefileTarget':
      await makefileHandlers.explainMakefileTarget(
        speak,
        intent.target,
        intent.language ?? 'en',
      );
      return;
    case 'explainBazel':
      await bazelHandlers.explainBazel(speak, intent.language ?? 'en');
      return;
    case 'listBazelTargets':
      await bazelHandlers.listBazelTargets(speak, intent.language ?? 'en');
      return;
    case 'bazelTargetDeps':
      await bazelHandlers.bazelTargetDeps(
        speak,
        intent.target,
        intent.language ?? 'en',
      );
      return;
    case 'explainCMake':
      await cmakeHandlers.explainCMake(speak, intent.language ?? 'en');
      return;
    case 'listCMakeTargets':
      await cmakeHandlers.listCMakeTargets(speak, intent.language ?? 'en');
      return;
    case 'cmakeTargetLinks':
      await cmakeHandlers.cmakeTargetLinks(
        speak,
        intent.target,
        intent.language ?? 'en',
      );
      return;
    case 'explainConanfile':
      await conanHandlers.explainConanfile(speak, intent.language ?? 'en');
      return;
    case 'listConanDependencies':
      await conanHandlers.listConanDependencies(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainVcpkgManifest':
      await conanHandlers.explainVcpkgManifest(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainMavenPom':
      await mavenHandlers.explainMavenPom(speak, intent.language ?? 'en');
      return;
    case 'listMavenDependencies':
      await mavenHandlers.listMavenDependencies(speak, intent.language ?? 'en');
      return;
    case 'explainAirflowDag':
      await airflowHandlers.explainAirflowDag(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listMavenPlugins':
      await mavenHandlers.listMavenPlugins(speak, intent.language ?? 'en');
      return;
    case 'listAirflowDagTasks':
      await airflowHandlers.listAirflowDagTasks(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'airflowTaskDependencies':
      await airflowHandlers.airflowTaskDependencies(
        speak,
        intent.task,
        intent.language ?? 'en',
        intent.direction ?? 'both',
      );
      return;
    case 'explainGitlabCi':
      await gitlabCiHandlers.explainGitlabCi(speak, intent.language ?? 'en');
      return;
    case 'listGitlabJobs':
      await gitlabCiHandlers.listGitlabJobs(speak, intent.language ?? 'en');
      return;
    case 'explainGitlabJob':
      await gitlabCiHandlers.explainGitlabJob(
        speak,
        intent.job,
        intent.language ?? 'en',
      );
      return;
    case 'explainPrecommitConfig':
      await precommitHandlers.explainPrecommitConfig(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listPrecommitHooks':
      await precommitHandlers.listPrecommitHooks(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'precommitHooksOnCommit':
      await precommitHandlers.precommitHooksOnCommit(
        speak,
      );
      return;
    case 'explainCircleCi':
      await circleCiHandlers.explainCircleCi(speak, intent.language ?? 'en');
      return;
    case 'listCircleCiJobs':
      await circleCiHandlers.listCircleCiJobs(speak, intent.language ?? 'en');
      return;
    case 'explainCircleCiJob':
      await circleCiHandlers.explainCircleCiJob(
        speak,
        intent.job,
        intent.language ?? 'en',
      );
      return;
    case 'explainAnsiblePlaybook':
      await ansibleHandlers.explainAnsiblePlaybook(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listAnsibleTasks':
      await ansibleHandlers.listAnsibleTasks(speak, intent.language ?? 'en');
      return;
    case 'listAnsibleRoles':
      await ansibleHandlers.listAnsibleRoles(speak, intent.language ?? 'en');
      return;
    case 'explainDbtProject':
      await dbtHandlers.explainDbtProject(speak, intent.language ?? 'en');
      return;
    case 'listDbtModels':
      await dbtHandlers.listDbtModels(speak, intent.language ?? 'en');
      return;
    case 'listDbtPackages':
      await dbtHandlers.listDbtPackages(speak, intent.language ?? 'en');
      return;
    case 'explainJenkinsfile':
      await jenkinsHandlers.explainJenkinsfile(speak, intent.language ?? 'en');
      return;
    case 'listJenkinsStages':
      await jenkinsHandlers.listJenkinsStages(speak, intent.language ?? 'en');
      return;
    case 'explainJenkinsStage':
      await jenkinsHandlers.explainJenkinsStage(
        speak,
        intent.stage,
        intent.language ?? 'en',
      );
      return;
    case 'explainAzurePipeline':
      await azureHandlers.explainAzurePipeline(speak, intent.language ?? 'en');
      return;
    case 'listAzureJobs':
      await azureHandlers.listAzureJobs(speak, intent.language ?? 'en');
      return;
    case 'explainAzureJob':
      await azureHandlers.explainAzureJob(
        speak,
        intent.job,
        intent.language ?? 'en',
      );
      return;
    case 'explainGradle':
      await gradleHandlers.explainGradle(speak, intent.language ?? 'en');
      return;
    case 'listGradleDependencies':
      await gradleHandlers.listGradleDependencies(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listGradleTasks':
      await gradleHandlers.listGradleTasks(speak, intent.language ?? 'en');
      return;
    case 'explainSbt':
      await sbtHandlers.explainSbt(speak, intent.language ?? 'en');
      return;
    case 'listSbtDependencies':
      await sbtHandlers.listSbtDependencies(speak, intent.language ?? 'en');
      return;
    case 'sbtScalaVersion':
      await sbtHandlers.sbtScalaVersion(speak, intent.language ?? 'en');
      return;
    case 'listPythonDependencies':
      await pyprojectHandlers.listPythonDependencies(speak, intent.language ?? 'en');
      return;
    case 'tsconfigTarget':
      await tsconfigHandlers.tsconfigTargetStatus(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainCron':
      await cronHandlers.explainCron(
        speak,
        intent.language ?? 'en',
        intent.expression,
      );
      return;
    case 'cronNextRuns':
      await cronHandlers.cronNextRuns(
        speak,
        intent.language ?? 'en',
        intent.expression,
      );
      return;
    case 'explainSql':
      await sqlHandlers.explainSql(speak, intent.language ?? 'en');
      return;
    case 'sqlTables':
      await sqlHandlers.sqlTables(speak, intent.language ?? 'en');
      return;
    case 'sqlDestructive':
      await sqlHandlers.sqlDestructive(speak, intent.language ?? 'en');
      return;
    case 'explainWorkflow':
      await actionsHandlers.explainWorkflow(speak, intent.language ?? 'en');
      return;
    case 'workflowJobs':
      await actionsHandlers.workflowJobs(speak, intent.language ?? 'en');
      return;
    case 'workflowTriggers':
      await actionsHandlers.workflowTriggers(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listEnvKeys':
      await envHandlers.listEnvKeys(speak, intent.language ?? 'en');
      return;
    case 'checkEnvKey':
      await envHandlers.checkEnvKey(
        intent.key,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'numberAtCursor':
      await convertHandlers.describeNumberAtCursor(
        speak,
        intent.language ?? 'en',
        intent.to,
      );
      return;
    case 'convertValue':
      await convertHandlers.convertSpokenValue(
        intent.value,
        intent.from,
        intent.to,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'compareEnvExample':
      await envHandlers.compareEnvExample(speak, intent.language ?? 'en');
      return;
    case 'listEnvFiles':
      await envHandlers.listEnvFiles(speak, intent.language ?? 'en');
      return;
    case 'envValuesRefused':
      await envHandlers.refuseEnvValues(speak, intent.language ?? 'en');
      return;
    case 'howManyBytes':
      await convertHandlers.howManyBytesIsThis(
        speak,
        intent.language ?? 'en',
        intent.to,
      );
      return;
    case 'timestampAtCursor':
      await convertHandlers.describeTimestampAtCursor(
        speak,
        intent.language ?? 'en',
        intent.value,
      );
      return;
    case 'a11yAudit':
      await a11yHandlers.auditAccessibility(speak, intent.language ?? 'en');
      return;
    case 'a11yNextIssue':
      await a11yHandlers.nextAccessibilityIssue(speak, intent.language ?? 'en');
      return;
    case 'keybindingConflicts':
      await keyConflictsHandlers.checkKeybindingConflicts(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'whichShortcutsConflict':
      await keyConflictsHandlers.whichShortcutsConflict(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'boundToKey':
      await keyConflictsHandlers.whatIsBoundToKey(
        speak,
        intent.key,
        intent.language ?? 'en',
      );
      return;
    case 'shortcutFor':
      await keysHandlers.shortcutForAction(
        intent.action,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'a11yStructure':
      await a11yHandlers.listHeadingsAndLandmarks(speak, intent.language ?? 'en');
      return;
    case 'listShortcuts':
      await keysHandlers.listShortcuts(
        intent.category,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainDockerfile':
      await dockerHandlers.explainDockerfile(speak, intent.language ?? 'en');
      return;
    case 'dockerBaseImage':
      await dockerHandlers.dockerBaseImage(speak, intent.language ?? 'en');
      return;
    case 'dockerPorts':
      await dockerHandlers.dockerPorts(speak, intent.language ?? 'en');
      return;
    case 'checkDockerfile':
      await dockerHandlers.checkDockerfile(speak, intent.language ?? 'en');
      return;
    case 'coverageSummary':
      await coverageHandlers.readCoverageSummary(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'coverageThisFile':
      await coverageHandlers.readCoverageThisFile(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'coverageNoFiles':
      await coverageHandlers.readCoverageNoFiles(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'testResultsFileSummary':
      await testResultsFileHandlers.explainTestResultsFile(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'testResultsFileFailures':
      await testResultsFileHandlers.failedTestsInResultsFile(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'testResultsFileSlowest':
      await testResultsFileHandlers.slowestTestsInResultsFile(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'licenseSummary':
      await licenseHandlers.readLicenseSummary(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'gitignoreCheck':
      await gitignoreHandlers.checkFileIgnored(
        speak,
        intent.target,
        intent.language ?? 'en',
      );
      return;
    case 'gitignoreSummary':
      await gitignoreHandlers.readGitignoreSummary(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'dependencyLicenses':
      await licenseHandlers.readDependencyLicenses(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'gitattributesFile':
      await gitattributesHandlers.readFileAttributes(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'gitattributesExplain':
      await gitattributesHandlers.explainGitattributes(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'gitattributesLfs':
      await gitattributesHandlers.readLfsPatterns(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'gitignoreTrackedSecrets':
      await gitignoreHandlers.checkTrackedSecrets(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'codeownersWhoOwns':
      await codeownersHandlers.whoOwnsThisFile(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'codeownersListOwners':
      await codeownersHandlers.listCodeOwners(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'codeownersExplain':
      await codeownersHandlers.explainCodeowners(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainEditorconfig':
      await editorconfigHandlers.explainEditorconfig(speak, intent.language ?? 'en');
      return;
    case 'issueTemplatesList':
      await issueTemplateHandlers.listIssueTemplates(speak, intent.language ?? 'en');
      return;
    case 'terraformExplain':
      await terraformHandlers.explainTerraform(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'editorconfigRulesForFile':
      await editorconfigHandlers.editorconfigRulesForFile(speak, intent.language ?? 'en');
      return;
    case 'terraformListResources':
      await terraformHandlers.listTerraformResources(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'editorconfigIndent':
      await editorconfigHandlers.editorconfigIndent(speak, intent.language ?? 'en');
      return;
    case 'issueTemplateAsk':
      await issueTemplateHandlers.readIssueTemplateAsk(
        speak,
        intent.name,
        intent.language ?? 'en',
      );
      return;
    case 'pullRequestTemplateAsk':
      await issueTemplateHandlers.readPullRequestTemplateAsk(speak, intent.language ?? 'en');
      return;
    case 'terraformVariables':
      await terraformHandlers.readTerraformVariables(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'pulumiExplain':
      await pulumiHandlers.explainPulumiProject(speak, intent.language ?? 'en');
      return;
    case 'packerExplain':
      await packerHandlers.explainPackerTemplate(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'pulumiListStacks':
      await pulumiHandlers.listPulumiStacks(speak, intent.language ?? 'en');
      return;
    case 'packerListProvisioners':
      await packerHandlers.listPackerProvisioners(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'pulumiConfig':
      await pulumiHandlers.readPulumiConfig(speak, intent.language ?? 'en');
      return;
    case 'packerVariables':
      await packerHandlers.readPackerVariables(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'k8sExplain':
      await k8sHandlers.explainKubernetesManifest(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'k8sContainers':
      await k8sHandlers.kubernetesContainers(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'k8sListResources':
      await k8sHandlers.listKubernetesResources(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'helmExplain':
      await helmHandlers.explainHelmChart(speak, intent.language ?? 'en');
      return;
    case 'helmValues':
      await helmHandlers.helmChartValues(speak, intent.language ?? 'en');
      return;
    case 'helmTemplates':
      await helmHandlers.listHelmTemplates(speak, intent.language ?? 'en');
      return;
    case 'kustomizeExplain':
      await kustomizeHandlers.explainKustomization(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'kustomizeImages':
      await kustomizeHandlers.kustomizationImages(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'kustomizePatches':
      await kustomizeHandlers.kustomizationPatches(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'skaffoldExplain':
      await skaffoldHandlers.explainSkaffoldConfig(speak, intent.language ?? 'en');
      return;
    case 'daggerExplain':
      await daggerHandlers.explainDaggerModule(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'skaffoldArtifacts':
      await skaffoldHandlers.skaffoldArtifacts(speak, intent.language ?? 'en');
      return;
    case 'daggerFunctions':
      await daggerHandlers.listDaggerFunctions(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'skaffoldProfiles':
      await skaffoldHandlers.skaffoldProfiles(speak, intent.language ?? 'en');
      return;
    case 'tiltExplain':
      await tiltHandlers.explainTiltfile(speak, intent.language ?? 'en');
      return;
    case 'tiltImages':
      await tiltHandlers.tiltImages(speak, intent.language ?? 'en');
      return;
    case 'tiltLocalResources':
      await tiltHandlers.tiltLocalResources(speak, intent.language ?? 'en');
      return;
    case 'daggerDependencies':
      await daggerHandlers.daggerModuleDependencies(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'intentRepair':
      // Speech only: repair never executes the repaired
      // command, destructive or not.
      await intentRepairHandlers.repairMisheardCommand(
        speak,
        intent.garbled,
        intent.language ?? 'en',
      );
      return;
    case 'intentRepairMishearings':
      await intentRepairHandlers.listKnownMishearings(speak, intent.language ?? 'en');
      return;
    case 'listenBudgetSummary':
      await listenBudgetHandlers.summariseFileWithinBudget(
        speak,
        intent.budgetSeconds,
        intent.language ?? 'en',
        intent.defaulted ?? false,
      );
      return;
    case 'listenBudgetContinue':
      await listenBudgetHandlers.continueListenSummary(speak, intent.language ?? 'en');
      return;
    case 'workflowPlan':
      await workflowPlanHandlers.planWorkflow(
        speak,
        intent.goal,
        intent.language ?? 'en',
      );
      return;
    case 'workflowList':
      await workflowPlanHandlers.listWorkflows(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'complexityFile':
      await complexityHandlers.explainFileComplexity(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'complexityWorst':
      await complexityHandlers.mostComplexFunction(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'complexityList':
      await complexityHandlers.listComplexFunctions(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'apiSurface':
      await apiSurfaceHandlers.explainPublicApi(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'apiExportedFunctions':
      await apiSurfaceHandlers.listExportedFunctions(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'apiDefaultExport':
      await apiSurfaceHandlers.whatIsDefaultExport(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'testGapList':
      await testGapHandlers.whichFilesHaveNoTests(speak, intent.language ?? 'en');
      return;
    case 'envUsageUsed':
      await envUsageHandlers.envVarsUsed(speak, intent.language ?? 'en');
      return;
    case 'envUsageMissing':
      await envUsageHandlers.envVarsMissingFromExample(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'testGapShare':
      await testGapHandlers.howMuchProjectHasTests(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'testGapOrphans':
      await testGapHandlers.areThereOrphanTests(speak, intent.language ?? 'en');
      return;
    case 'envUsageUnused':
      await envUsageHandlers.documentedEnvVarsUnused(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'hotFiles':
      await hotFilesHandlers.hotFilesAloud(speak, intent.language ?? 'en');
      return;
    case 'hotFolders':
      await hotFilesHandlers.hotFoldersAloud(speak, intent.language ?? 'en');
      return;
    case 'coChangeFiles':
      await hotFilesHandlers.coChangeFilesAloud(speak, intent.language ?? 'en');
      return;
    case 'testNamesOutline':
      await testNamesHandlers.whatTestsAreInThisFile(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'testNamesCount':
      await testNamesHandlers.howManyTestsInThisFile(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'testNamesFlags':
      await testNamesHandlers.skippedOrFocusedTestsHere(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'whatsNewTour':
      await whatsNewHandlers.whatsNewAloud(speak, intent.language ?? 'en');
      return;
    case 'whatsNewArea':
      await whatsNewHandlers.whatsNewForAreaAloud(
        speak,
        intent.area,
        intent.language ?? 'en',
      );
      return;
    case 'surpriseCommand':
      await whatsNewHandlers.surpriseCommandAloud(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'lockHealthExplain':
      await lockHealthHandlers.explainLockfileHealth(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'lockHealthDuplicates':
      await lockHealthHandlers.duplicateLockPackages(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'lockHealthScripts':
      await lockHealthHandlers.installScriptPackages(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'intentRepairExplain':
      await intentRepairHandlers.explainCommandRepair(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'listenBudgetTime':
      await listenBudgetHandlers.listeningTimeAloud(
        speak,
        intent.scope,
        intent.language ?? 'en',
      );
      return;
    case 'workflowCapabilities':
      await workflowPlanHandlers.workflowCapabilities(
        speak,
        intent.goal,
        intent.language ?? 'en',
      );
      return;
    case 'errorMemoryCheck':
      await errorMemoryHandlers.checkSeenBefore(
        speak,
        intent.message,
        intent.language ?? 'en',
      );
      return;
    case 'errorMemoryFrequent':
      await errorMemoryHandlers.recurringErrors(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'errorMemoryForget':
      await errorMemoryHandlers.forgetRememberedErrors(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'errorMemoryRemember':
      await errorMemoryHandlers.rememberError(
        speak,
        intent.message,
        intent.language ?? 'en',
      );
      return;
    case 'errorMemoryFix':
      await errorMemoryHandlers.rememberFix(
        speak,
        intent.note,
        intent.language ?? 'en',
      );
      return;
    case 'diffRiskReview':
      await diffRiskHandlers.reviewDiffRisks(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'diffRiskFlags':
      await diffRiskHandlers.diffRiskFlags(speak, intent.language ?? 'en');
      return;
    case 'diffRiskBiggest':
      await diffRiskHandlers.biggestChangedFilesAloud(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'whereWasI':
      await whereWasIHandlers.whereWasIAloud(speak, intent.language ?? 'en');
      return;
    case 'openRightNow':
      await whereWasIHandlers.openRightNowAloud(speak, intent.language ?? 'en');
      return;
    case 'releaseNotesDraft':
      await releaseNotesHandlers.draftReleaseNotes(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'needsAttention':
      await whereWasIHandlers.needsAttentionAloud(speak, intent.language ?? 'en');
      return;
    case 'releaseNotesFeatures':
      await releaseNotesHandlers.newFeaturesSinceRelease(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'releaseNotesBreaking':
      await releaseNotesHandlers.breakingChangesSinceRelease(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'nixExplain':
      await nixHandlers.explainNixFlake(speak, intent.language ?? 'en');
      return;
    case 'nixShellPackages':
      await nixHandlers.nixShellPackages(speak, intent.language ?? 'en');
      return;
    case 'nixFlakeInputs':
      await nixHandlers.listFlakeInputs(speak, intent.language ?? 'en');
      return;
    case 'explainVagrantfile':
      await vagrantHandlers.explainVagrantfile(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'vagrantPorts':
      await vagrantHandlers.vagrantPorts(speak, intent.language ?? 'en');
      return;
    case 'vagrantProvisioners':
      await vagrantHandlers.vagrantProvisioners(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainDenoConfig':
      await denoHandlers.explainDenoConfig(speak, intent.language ?? 'en');
      return;
    case 'listDenoTasks':
      await denoHandlers.listDenoTasks(speak, intent.language ?? 'en');
      return;
    case 'denoImports':
      await denoHandlers.denoImports(speak, intent.language ?? 'en');
      return;
    case 'mdCheckLinks':
      await mdLinksHandlers.checkLinksInThisFile(speak, intent.language ?? 'en');
      return;
    case 'identifyToken':
      await tokenHandlers.identifyTokenAtCursor(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'mdNextBrokenLink':
      await mdLinksHandlers.nextBrokenLink(speak, intent.language ?? 'en');
      return;
    case 'changelogLatest':
      await changelogHandlers.readLatestChangelog(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'changelogVersion':
      await changelogHandlers.readChangelogVersion(
        speak,
        intent.version,
        intent.language ?? 'en',
      );
      return;
    case 'changelogVersions':
      await changelogHandlers.listChangelogVersions(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'documentStats':
      await docReadHandlers.documentStats(speak, intent.language ?? 'en');
      return;
    case 'csvStats':
      await csvTableHandlers.csvStats(speak, intent.language ?? 'en');
      return;
    case 'readCsvRow':
      await csvTableHandlers.readCsvRow(
        intent.direction,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'goToCsvRow':
      await csvTableHandlers.goToCsvRow(
        intent.row,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'readCsvColumn':
      await csvTableHandlers.readCsvColumn(
        intent.name,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'findCsvRow':
      await csvTableHandlers.findCsvRow(
        intent.column,
        intent.value,
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'explainError':
      await understand.explainError(speak);
      return;
    case 'explainWithMuse':
      await understand.explainWithMuse('code', speak, hooks.museSecrets);
      return;
    case 'askMuseAboutError':
      await understand.explainWithMuse('error', speak, hooks.museSecrets);
      return;
    case 'askMuseFollowUp':
      await understand.askMuseFollowUp(intent.question, speak, hooks.museSecrets);
      return;
    case 'explainMore':
      await understand.askMuseFollowUp(
        'Explain this in more detail.',
        speak,
        hooks.museSecrets,
      );
      return;
    case 'reviewFileWithMuse':
      await museReview.reviewFileWithMuse(speak, hooks.museSecrets);
      return;
    case 'suggestFix':
      await museReview.suggestFix(speak, hooks.museSecrets);
      return;
    case 'confirmFix':
      await museReview.confirmFix(speak);
      return;
    case 'cancelFix':
      await museReview.cancelFix(speak);
      return;
    case 'explainSelection':
      await aiSelectionHandlers.explainSelection(speak, hooks.museSecrets);
      return;
    case 'simplifySelection':
      await aiSelectionHandlers.proposeSimplifySelection(speak, hooks.museSecrets);
      return;
    case 'addErrorHandling':
      await aiSelectionHandlers.proposeAddErrorHandling(speak, hooks.museSecrets);
      return;
    case 'generateTestsPreview':
      await aiSelectionHandlers.proposeGenerateTestsPreview(speak, hooks.museSecrets);
      return;
    case 'confirmAiPreview':
      await aiSelectionHandlers.confirmAiPreview(speak);
      return;
    case 'cancelAiPreview':
      await aiSelectionHandlers.cancelAiPreview(speak);
      return;
    case 'askCodebase':
      await pairProgrammer.askCodebase(intent.question, speak, hooks.museSecrets);
      return;
    case 'walkRepo':
      await pairProgrammer.walkRepo(speak);
      return;
    case 'describeFile':
      await pairProgrammer.describeFile(speak, hooks.museSecrets);
      return;
    case 'goThere':
      await pairProgrammer.goToPendingTarget(speak);
      return;
    case 'dismissPending':
      await pairProgrammer.dismissPendingTarget(speak);
      return;
    case 'offlineStatus':
      await offlineStatus(speak, hooks);
      return;
    case 'reviewDiff':
      await git.reviewDiff(speak);
      return;
    case 'nextDiffHunk':
      // During a PR review the same phrases walk the PR's hunks.
      if (github.isPrReviewActive()) {
        await github.nextPrHunk(speak);
      } else {
        await git.nextDiffHunk(speak);
      }
      return;
    case 'prevDiffHunk':
      if (github.isPrReviewActive()) {
        await github.prevPrHunk(speak);
      } else {
        await git.prevDiffHunk(speak);
      }
      return;
    case 'approveDiffHunk':
      if (github.isPrReviewActive()) {
        await github.approvePrHunk(speak, githubDeps(hooks));
      } else {
        await git.approveDiffHunk(speak);
      }
      return;
    case 'undoDiffHunk':
      if (github.isPrReviewActive()) {
        await github.undoPrHunk(speak, githubDeps(hooks));
      } else {
        await git.undoDiffHunk(speak);
      }
      return;
    case 'createPullRequest':
      await github.createPullRequest(speak, githubDeps(hooks));
      return;
    case 'setPrTitle':
      await github.setPrTitle(intent.title, speak);
      return;
    case 'setPrDescription':
      await github.setPrDescription(intent.description, speak);
      return;
    case 'confirmPullRequest':
      await github.confirmPullRequest(speak, githubDeps(hooks));
      return;
    case 'cancelPullRequest':
      await github.cancelPullRequest(speak);
      return;
    case 'reviewPullRequest':
      await github.reviewPullRequest(intent.number, speak, githubDeps(hooks));
      return;
    case 'resolveConflict':
      await github.resolveConflict(
        intent.choice,
        intent.file,
        speak,
        githubDeps(hooks),
      );
      return;
    case 'resolveConflictChoice':
      await github.resolveConflictChoice(
        intent.choice,
        speak,
        githubDeps(hooks),
      );
      return;
    case 'mergePullRequest':
      await github.mergePullRequest(speak, githubDeps(hooks));
      return;
    case 'setGitHubToken':
      if (hooks.onSetGitHubToken) {
        await hooks.onSetGitHubToken();
      } else {
        await speak(
          'To set a GitHub token, run Blind Coders: Set GitHub Token from the Command Palette.',
        );
      }
      return;
    case 'clearGitHubToken':
      if (!hooks.githubSecrets) {
        await speak('GitHub token storage is not available.');
        return;
      }
      if (await github.clearGitHubToken(hooks.githubSecrets)) {
        await speak('GitHub token cleared.');
      } else {
        await speak('Could not clear the GitHub token from secure storage.');
      }
      return;
    case 'setGradiumApiKey':
      // The key itself is typed into a masked box owned by
      // extension.ts — never spoken, so it cannot land in a
      // transcript, a log or the sidebar history.
      if (hooks.onSetGradiumApiKey) {
        await hooks.onSetGradiumApiKey();
      } else {
        await speak(
          'To set a Gradium API key, run Blind Coders: Set Gradium API Key from the Command Palette.',
        );
      }
      return;
    case 'clearGradiumApiKey':
      if (hooks.onClearGradiumApiKey) {
        await hooks.onClearGradiumApiKey();
      } else {
        await speak(
          'To clear the Gradium API key, run Blind Coders: Clear Gradium API Key from the Command Palette.',
        );
      }
      return;
    case 'highContrastOn':
      await display.setHighContrast(true, speak);
      return;
    case 'highContrastOff':
      await display.setHighContrast(false, speak);
      return;
    case 'fontSizeBigger':
      await display.adjustFontSize('bigger', speak);
      return;
    case 'fontSizeSmaller':
      await display.adjustFontSize('smaller', speak);
      return;
    case 'wordWrapOn':
      await display.setWordWrap(true, speak);
      return;
    case 'wordWrapOff':
      await display.setWordWrap(false, speak);
      return;
    case 'screenReaderOn':
      await display.setScreenReaderMode(true, speak);
      return;
    case 'screenReaderOff':
      await display.setScreenReaderMode(false, speak);
      return;
    case 'setVerbosity':
      await settingsVoiceHandlers.setVerbosity(intent.verbosity, speak);
      return;
    case 'speechRateFaster':
      await settingsVoiceHandlers.adjustSpeechRate('faster', speak);
      return;
    case 'speechRateSlower':
      await settingsVoiceHandlers.adjustSpeechRate('slower', speak);
      return;
    case 'setSpeechRate':
      await settingsVoiceHandlers.setSpeechRate(intent.rate, speak);
      return;
    case 'setTheme':
      await settingsVoiceHandlers.setTheme(intent.theme, speak);
      return;
    case 'setLargeText':
      await display.setLargeText(intent.on, speak);
      return;
    case 'setFontSize':
      await settingsVoiceHandlers.setFontSize(intent.size, speak);
      return;
    case 'setLanguage':
      await settingsVoiceHandlers.setLanguage(intent.language, speak);
      return;
    case 'readSettings':
      await settingsVoiceHandlers.readSettings(speak);
      return;
    case 'listDependencies':
      await packageVoiceHandlers.listDependencies(intent.kind, speak);
      return;
    case 'listPackageScripts':
      await packageVoiceHandlers.listPackageScripts(speak);
      return;
    case 'installPackage':
      await packageVoiceHandlers.proposeInstallPackage(
        intent.name,
        intent.dev,
        speak,
      );
      return;
    case 'confirmInstallPackage':
      await packageVoiceHandlers.confirmInstallPackage(speak);
      return;
    case 'cancelInstallPackage':
      await packageVoiceHandlers.cancelInstallPackage(speak);
      return;
    case 'checkOutdatedPackages':
      await packageVoiceHandlers.checkOutdatedPackages(speak, {
        runOutdated: hooks.packageOutdatedRunner,
      });
      return;
    case 'addCommentAbove':
      await docsVoiceHandlers.addCommentAbove(intent.text, speak);
      return;
    case 'addTodo':
      await docsVoiceHandlers.addTodo(intent.text, speak);
      return;
    case 'listTodos':
      await docsVoiceHandlers.listTodos(intent.scope, speak);
      return;
    case 'addDocstring':
      await docsVoiceHandlers.addDocstring(speak);
      return;
    case 'selectThisLine':
      await selectEditHandlers.selectThisLine(speak);
      return;
    case 'selectThisFunction':
      await selectEditHandlers.selectThisFunction(speak);
      return;
    case 'selectThisBlock':
      await selectEditHandlers.selectThisBlock(speak);
      return;
    case 'deleteLine':
      await selectEditHandlers.proposeDeleteLine(speak);
      return;
    case 'confirmDeleteLine':
      await selectEditHandlers.confirmDeleteLine(speak);
      return;
    case 'cancelDeleteLine':
      await selectEditHandlers.cancelDeleteLine(speak);
      return;
    case 'duplicateLine':
      await selectEditHandlers.duplicateLine(speak);
      return;
    case 'moveLine':
      await selectEditHandlers.moveLine(intent.direction, speak);
      return;
    case 'toggleComment':
      await selectEditHandlers.toggleComment(speak);
      return;
    case 'indentLines':
      await selectEditHandlers.indentOrOutdent(intent.direction, speak);
      return;
    case 'readForBraille':
      await braille.readForBraille(speak);
      return;
    case 'showBraille':
      await braille.showBraille(speak);
      return;
    case 'braillePanForward':
      await braille.panBraille('forward', speak);
      return;
    case 'braillePanBack':
      await braille.panBraille('back', speak);
      return;
    case 'brailleRouteToCell':
      await braille.routeBrailleCursorToCell(intent.cell, speak);
      return;
    case 'stopListening':
      hooks.onStopListening?.();
      return;
    case 'stopSpeaking': {
      // Silence is the confirmation when something was cut off —
      // speaking "stopped" right after "stop speaking" defeats it.
      // Only when nothing was speaking does the user need words,
      // so they know the command was heard at all.
      const cancelled = hooks.onStopSpeaking?.() ?? 0;
      if (cancelled === 0) {
        await speak('Nothing is speaking.');
      }
      return;
    }
    case 'startTranslation':
      if (hooks.onStartTranslation) {
        await hooks.onStartTranslation(intent.targetLanguage);
      } else {
        await speak('Translation needs the voice session. Say start listening first.');
      }
      return;
    case 'stopTranslation':
      hooks.onStopTranslation?.();
      return;
    case 'cloneVoice':
      if (hooks.onCloneVoice) {
        await hooks.onCloneVoice();
      } else {
        await speak('Voice cloning needs the voice session. Say start listening first.');
      }
      return;
    case 'teachCommand':
      if (hooks.onTeachCommand) {
        await hooks.onTeachCommand();
      } else {
        await speak(
          'To teach a command, say "when I say ship it, do commit with message tidy up then push".',
        );
      }
      return;
    case 'teachMacro':
      await teachMacroFromVoice(intent.phrase, intent.actionsText, speak, hooks);
      return;
    case 'listMacros':
      await listMacros(speak, hooks);
      return;
    case 'forgetMacro':
      await forgetMacro(intent.phrase, speak, hooks);
      return;
    case 'runMacro':
      await runMacro(intent.phrase, speak, hooks);
      return;
    case 'exportSettings':
      await exportSettings(speak, hooks);
      return;
    case 'importSettings':
      await importSettings(speak, hooks);
      return;
    case 'addBookmark':
      await bookmarkHandlers.addBookmark(intent.name, speak, hooks.bookmarkStore);
      return;
    case 'goToBookmark':
      await bookmarkHandlers.goToBookmark(intent.name, speak, hooks.bookmarkStore);
      return;
    case 'listBookmarks':
      await bookmarkHandlers.listBookmarks(speak, hooks.bookmarkStore);
      return;
    case 'deleteBookmark':
      await bookmarkHandlers.deleteBookmark(intent.name, speak, hooks.bookmarkStore);
      return;
    case 'copyLine':
      await bookmarkHandlers.copyLine(speak);
      return;
    case 'copySelection':
      await bookmarkHandlers.copySelection(speak);
      return;
    case 'readClipboard':
      await bookmarkHandlers.readClipboard(speak);
      return;
    case 'pasteClipboard':
      await bookmarkHandlers.pasteClipboard(speak);
      return;
    case 'confirmPaste':
      await bookmarkHandlers.confirmPaste(speak);
      return;
    case 'cancelPaste':
      await bookmarkHandlers.cancelPaste(speak);
      return;
    case 'addNote':
      await noteHandlers.addNote(
        intent.text,
        speak,
        hooks.noteStore ?? hooks.bookmarkStore,
      );
      return;
    case 'listNotes':
      await noteHandlers.listNotes(
        intent.scope,
        speak,
        hooks.noteStore ?? hooks.bookmarkStore,
      );
      return;
    case 'readNote':
      await noteHandlers.readNote(
        intent,
        speak,
        hooks.noteStore ?? hooks.bookmarkStore,
      );
      return;
    case 'deleteNote':
      await noteHandlers.deleteNote(
        intent,
        speak,
        hooks.noteStore ?? hooks.bookmarkStore,
      );
      return;
    case 'workspaceSummary':
      await workspaceSummaryHandlers.workspaceSummary(
        speak,
        intent.language ?? 'en',
      );
      return;
    case 'foldCode':
      await foldHandlers.foldOrUnfold('fold', intent.scope, speak, {
        name: intent.name,
        language: intent.language ?? 'en',
      });
      return;
    case 'unfoldCode':
      await foldHandlers.foldOrUnfold('unfold', intent.scope, speak, {
        name: intent.name,
        language: intent.language ?? 'en',
      });
      return;
    case 'toggleFold':
      await foldHandlers.toggleFoldHere(speak, intent.language ?? 'en');
      return;
    case 'listFoldedRegions':
      await foldHandlers.listFoldedRegions(speak, intent.language ?? 'en');
      return;
    case 'sessionRecap':
      await sessionRecap(speak);
      return;
    case 'undoHistory':
      await undoHistory(speak);
      return;
    case 'undoEdit':
      await undoEdit(speak);
      return;
    case 'redoEdit':
      await redoEdit(speak);
      return;
    case 'repeatAnnouncement':
      await repeatLastAnnouncement(speak);
      return;
    case 'help':
      await speak(helpModule.formatHelp(intent.topic));
      return;
    case 'welcome':
      await speak(formatWelcome());
      return;
    case 'startTutorial':
      await tutorialHandlers.startTutorialLesson(speak, hooks.tutorialStore);
      return;
    case 'nextTutorialLesson':
      await tutorialHandlers.nextTutorialLesson(speak, hooks.tutorialStore);
      return;
    case 'previousTutorialLesson':
      await tutorialHandlers.previousTutorialLesson(
        speak,
        hooks.tutorialStore,
      );
      return;
    case 'repeatTutorialLesson':
      await tutorialHandlers.repeatTutorialLesson(speak, hooks.tutorialStore);
      return;
    case 'tutorialPractice':
      await tutorialHandlers.tutorialPractice(speak, hooks.tutorialStore);
      return;
    case 'tutorialProgress':
      await tutorialHandlers.tutorialProgress(speak, hooks.tutorialStore);
      return;
    case 'restartTutorial':
      await tutorialHandlers.restartTutorialLesson(speak, hooks.tutorialStore);
      return;
    case 'unknown':
      await speak(
        unknownCommandMessage(
          intent.raw,
          resolveVerbosity(
            vscode.workspace.getConfiguration('blindCoders').get('verbosity'),
          ),
        ),
      );
      return;
  }
}
