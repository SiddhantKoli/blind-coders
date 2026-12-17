import { resolveSpokenTemplateName } from './appTemplates';
import { pendingConfirmKind } from './pendingConfirm';
import { isUsableBookmarkName } from './bookmarks';
import { isUsableNoteText } from './notes';
import { normalizeSpokenFileName } from './fileExplorer';
import { parseHindiTaskPhrase, parseTaskPhrase } from './taskPhrase';
import { parseHindiSnippetPhrase, parseSnippetPhrase } from './snippetPhrase';
import { parseSummaryPhrase } from './summaryPhrase';
import type { AppTemplateId } from './appTemplates';

/**
  * Voice command parser — pure TypeScript, no VS Code dependency.
  *
  * Turns a transcript ("open file auth", "go to line forty two") into a
  * typed Intent that commands.ts can execute. Because this module never
  * imports 'vscode', it is unit-testable with plain node (see
  * src/test/parser.test.ts) and reusable by the simulate-voice-command
  * path, which runs the exact same code as live speech.
  */

export type Intent =
  | { type: 'openFile'; name: string }
  | { type: 'listFiles'; folder?: string; here?: boolean }
  | { type: 'listFolders'; folder?: string; here?: boolean }
  | { type: 'recentFiles' }
  | { type: 'openRecentFile' }
  | { type: 'createFile'; name: string }
  | { type: 'renameFile'; name?: string; newName: string }
  | { type: 'deleteFile'; name?: string; folder?: boolean }
  | { type: 'confirmFileOperation' }
  | { type: 'cancelFileOperation' }
  | { type: 'goToLine'; line: number }
  | { type: 'goToSymbol'; name: string; kind?: 'function' | 'class' }
  | { type: 'readLine' }
  | { type: 'readSelection' }
  | { type: 'whereAmI' }
  | { type: 'spellWord' }
  | { type: 'readCharacters' }
  | { type: 'whatIsSelected' }
  | { type: 'readFile' }
  | { type: 'continueReading' }
  | { type: 'readTerminal' }
  | { type: 'readTerminalAll' }
  | { type: 'runTerminalCommand'; command: string }
  | { type: 'confirmTerminalCommand' }
  | { type: 'cancelTerminalCommand' }
  | { type: 'listTerminals' }
  | { type: 'readLastTerminalOutput' }
  | { type: 'killTerminal'; name?: string; index?: number }
  | { type: 'confirmKillTerminal' }
  | { type: 'cancelKillTerminal' }
  | { type: 'readProblems' }
  | { type: 'listErrors'; scope: 'file' | 'workspace' }
  | { type: 'nextError' }
  | { type: 'prevError' }
  | { type: 'firstError' }
  | { type: 'lastError' }
  | { type: 'run' }
  | { type: 'runTests' }
  | { type: 'runTestsInFile'; file?: string }
  | { type: 'runSingleTest'; name: string; file?: string }
  | { type: 'rerunFailedTests' }
  | { type: 'testSummaryHistory' }
  | { type: 'confirmTestCommand' }
  | { type: 'cancelTestCommand' }
  | { type: 'tddTestFunction' }
  | { type: 'tddRunAndFix' }
  | { type: 'tddFixFailure' }
  | { type: 'tddConfirmFix' }
  | { type: 'tddCancelFix' }
  | { type: 'build' }
  | { type: 'save' }
  | { type: 'closeEditor' }
  | { type: 'showTerminal' }
  | { type: 'toggleSidebar' }
  | { type: 'togglePanel' }
  | { type: 'dictate'; text: string }
  | { type: 'generateCode'; request: string }
  | { type: 'startTranslation'; targetLanguage?: string }
  | { type: 'stopTranslation' }
  | { type: 'cloneVoice' }
  | { type: 'stopListening' }
  | { type: 'stopSpeaking' }
  | { type: 'setBreakpoint' }
  | { type: 'removeBreakpoint' }
  | { type: 'listBreakpoints' }
  | { type: 'startDebugging' }
  | { type: 'debugStep'; step: 'over' | 'into' | 'out' }
  | { type: 'debugContinue' }
  | { type: 'debugValue'; name: string }
  | { type: 'stopDebugging' }
  | { type: 'setBreakpointAtLine'; line: number }
  | { type: 'removeBreakpointAtLine'; line: number }
  | { type: 'toggleBreakpoint' }
  | { type: 'enableBreakpoint' }
  | { type: 'disableBreakpoint' }
  | { type: 'removeAllBreakpoints' }
  | { type: 'debugPause' }
  | { type: 'debugRestart' }
  | { type: 'debugCallStack' }
  | { type: 'debugVariables' }
  | { type: 'addWatch'; expression: string }
  | { type: 'listWatch' }
  | { type: 'removeWatch'; target: string }
  | { type: 'clearWatch' }
  | { type: 'gitStatus' }
  | { type: 'gitCommit'; message: string }
  | { type: 'gitPush' }
  | { type: 'gitCheckout'; branch: string }
  | { type: 'gitBranch' }
  | { type: 'gitStatusDetailed' }
  | { type: 'gitDiffSummary' }
  | { type: 'gitLastCommits'; count?: number }
  | { type: 'gitListBranches' }
  | { type: 'gitStashList' }
  | { type: 'gitConfirmCheckout' }
  | { type: 'gitCancelCheckout' }
  | { type: 'fileOutline' }
  | { type: 'listFunctions' }
  | { type: 'listClasses' }
  | { type: 'nextFunction' }
  | { type: 'prevFunction' }
  | { type: 'nextClass' }
  | { type: 'prevClass' }
  | { type: 'explainFunction' }
  | { type: 'generateTests' }
  | { type: 'generateTestsWithMuse' }
  | { type: 'sonifyFile' }
  | { type: 'describeFileStructure' }
  | { type: 'nextSonifiedFunction' }
  | { type: 'prevSonifiedFunction' }
  | { type: 'findUsages'; name?: string }
  | { type: 'explainError' }
  | { type: 'explainWithMuse' }
  | { type: 'askMuseAboutError' }
  | { type: 'askMuseFollowUp'; question: string }
  | { type: 'explainMore' }
  | { type: 'reviewFileWithMuse' }
  | { type: 'suggestFix' }
  | { type: 'confirmFix' }
  | { type: 'cancelFix' }
  | { type: 'explainSelection' }
  | { type: 'simplifySelection' }
  | { type: 'addErrorHandling' }
  | { type: 'generateTestsPreview' }
  | { type: 'confirmAiPreview' }
  | { type: 'cancelAiPreview' }
  | { type: 'askCodebase'; question: string }
  | { type: 'walkRepo' }
  | { type: 'describeFile' }
  | { type: 'goThere' }
  | { type: 'dismissPending' }
  | { type: 'renameSymbol'; newName: string; expectedOldName?: string }
  | { type: 'confirmRename' }
  | { type: 'cancelRename' }
  | { type: 'formatDocument' }
  | { type: 'formatSelection' }
  | { type: 'organizeImports' }
  | { type: 'listQuickFixes' }
  | { type: 'applyQuickFix'; choice?: string | number }
  | { type: 'confirmQuickFix' }
  | { type: 'cancelQuickFix' }
  | { type: 'extractFunction'; name?: string }
  | { type: 'findAll'; text: string; scope: 'file' | 'workspace' }
  | { type: 'nextMatch' }
  | { type: 'prevMatch' }
  | { type: 'firstMatch' }
  | { type: 'lastMatch' }
  | { type: 'countMatches'; text?: string; scope?: 'file' | 'workspace' }
  | { type: 'replace'; from: string; to: string; scope: 'file' | 'workspace' }
  | { type: 'confirmReplace' }
  | { type: 'cancelReplace' }
  | { type: 'selectLines'; direction: 'next' | 'previous'; count: number }
  | { type: 'selectOccurrences'; text: string }
  | {
      type: 'insertSnippet';
      kind:
        | 'forLoop'
        | 'reactComponent'
        | 'function'
        | 'class'
        | 'if'
        | 'ifElse'
        | 'tryCatch';
      name?: string;
    }
  | { type: 'listSnippets' }
  | { type: 'readTestResults' }
  | { type: 'readPage'; url?: string }
  | { type: 'readPageHeadings' }
  | { type: 'readPageButtons' }
  | { type: 'readPageLinks' }
  | { type: 'readPageMissingAlt' }
  | { type: 'reviewDiff' }
  | { type: 'nextDiffHunk' }
  | { type: 'prevDiffHunk' }
  | { type: 'approveDiffHunk' }
  | { type: 'undoDiffHunk' }
  | { type: 'createPullRequest' }
  | { type: 'setPrTitle'; title: string }
  | { type: 'setPrDescription'; description: string }
  | { type: 'confirmPullRequest' }
  | { type: 'cancelPullRequest' }
  | { type: 'reviewPullRequest'; number?: number }
  | {
      type: 'resolveConflict';
      choice?: 'ours' | 'theirs' | 'both';
      file?: string;
    }
  | { type: 'resolveConflictChoice'; choice: 'ours' | 'theirs' | 'both' }
  | { type: 'mergePullRequest' }
  | { type: 'setGitHubToken' }
  | { type: 'clearGitHubToken' }
  | { type: 'setGradiumApiKey' }
  | { type: 'clearGradiumApiKey' }
  | { type: 'buildApp'; template: AppTemplateId }
  | { type: 'describeLastBuild' }
  | { type: 'confirmAppBuild' }
  | { type: 'cancelAppBuild' }
  | { type: 'setConditionalBreakpoint'; condition: string }
  | { type: 'listConditionalBreakpoints' }
  | { type: 'removeBreakpointCondition' }
  | { type: 'highContrastOn' }
  | { type: 'highContrastOff' }
  | { type: 'fontSizeBigger' }
  | { type: 'fontSizeSmaller' }
  | { type: 'wordWrapOn' }
  | { type: 'wordWrapOff' }
  | { type: 'screenReaderOn' }
  | { type: 'screenReaderOff' }
  | { type: 'setVerbosity'; verbosity: 'brief' | 'normal' }
  | { type: 'speechRateFaster' }
  | { type: 'speechRateSlower' }
  | { type: 'setSpeechRate'; rate: number }
  | { type: 'setTheme'; theme: 'dark' | 'light' | 'highContrast' }
  | { type: 'setFontSize'; size: number }
  | { type: 'setLanguage'; language: 'hi' | 'en' }
  | { type: 'readSettings' }
  | {
      type: 'listDependencies';
      kind: 'dependencies' | 'devDependencies' | 'all';
    }
  | { type: 'listPackageScripts' }
  | { type: 'installPackage'; name: string; dev: boolean }
  | { type: 'confirmInstallPackage' }
  | { type: 'cancelInstallPackage' }
  | { type: 'checkOutdatedPackages' }
  | { type: 'listTasks' }
  | { type: 'runNamedTask'; name: string; kind?: 'task' | 'script' }
  | { type: 'confirmRunTask' }
  | { type: 'cancelRunTask' }
  | { type: 'stopTask'; name?: string }
  | { type: 'addCommentAbove'; text: string }
  | { type: 'addTodo'; text?: string }
  | { type: 'listTodos'; scope: 'file' | 'workspace' }
  | { type: 'addDocstring' }
  | { type: 'selectThisLine' }
  | { type: 'selectThisFunction' }
  | { type: 'selectThisBlock' }
  | { type: 'deleteLine' }
  | { type: 'confirmDeleteLine' }
  | { type: 'cancelDeleteLine' }
  | { type: 'duplicateLine' }
  | { type: 'moveLine'; direction: 'up' | 'down' }
  | { type: 'toggleComment' }
  | { type: 'indentLines'; direction: 'indent' | 'outdent' }
  | { type: 'listOpenTabs' }
  | { type: 'switchTab'; name?: string; index?: number }
  | { type: 'nextTab' }
  | { type: 'prevTab' }
  | { type: 'closeTab'; name?: string; index?: number }
  | { type: 'confirmCloseTab' }
  | { type: 'cancelCloseTab' }
  | { type: 'splitEditor'; direction: 'right' | 'down' }
  | { type: 'focusOtherGroup' }
  | { type: 'readForBraille' }
  | { type: 'showBraille' }
  | { type: 'braillePanForward' }
  | { type: 'braillePanBack' }
  | { type: 'brailleRouteToCell'; cell: number }
  | { type: 'teachCommand' }
  | { type: 'teachMacro'; phrase: string; actionsText: string }
  | { type: 'listMacros' }
  | { type: 'forgetMacro'; phrase: string }
  | { type: 'runMacro'; phrase: string }
  | { type: 'exportSettings' }
  | { type: 'importSettings' }
  | { type: 'offlineStatus' }
  | { type: 'addBookmark'; name?: string }
  | { type: 'goToBookmark'; name: string }
  | { type: 'listBookmarks' }
  | { type: 'deleteBookmark'; name?: string }
  | { type: 'copyLine' }
  | { type: 'copySelection' }
  | { type: 'readClipboard' }
  | { type: 'pasteClipboard' }
  | { type: 'confirmPaste' }
  | { type: 'cancelPaste' }
  | { type: 'addNote'; text?: string }
  | { type: 'listNotes'; scope?: 'all' | 'file' | 'line' }
  | {
      type: 'readNote';
      number?: number;
      latest?: boolean;
      keyword?: string;
      thisLine?: boolean;
    }
  | {
      type: 'deleteNote';
      number?: number;
      latest?: boolean;
      keyword?: string;
      thisLine?: boolean;
    }
  | { type: 'workspaceSummary'; language?: 'hi' | 'en' }
  | { type: 'sessionRecap' }
  | { type: 'undoHistory' }
  | { type: 'undoEdit' }
  | { type: 'redoEdit' }
  | { type: 'repeatAnnouncement' }
  | { type: 'help'; topic?: string }
  | { type: 'welcome' }
  | { type: 'startTutorial' }
  | { type: 'nextTutorialLesson' }
  | { type: 'previousTutorialLesson' }
  | { type: 'repeatTutorialLesson' }
  | { type: 'tutorialPractice' }
  | { type: 'tutorialProgress' }
  | { type: 'restartTutorial' }
  | { type: 'unknown'; raw: string };

/**
  * Minimal shape of a user-taught macro, kept here so the parser never
  * imports the macro module (which imports the parser for collision
  * checks — importing back would be a cycle).
  */
export interface MacroLike {
  phrase: string;
}

/**
  * Spoken language names (and ISO codes) -> ISO 639-1 codes, for
  * "translate to <language>". Only languages Gradium documents support are
  * listed; an unknown name resolves to undefined and the caller falls back
  * to the configured default target language.
  */
export const LANGUAGE_NAMES: Record<string, string> = {
  hindi: 'hi',
  english: 'en',
  spanish: 'es',
  french: 'fr',
  german: 'de',
  tamil: 'ta',
  telugu: 'te',
  bengali: 'bn',
  marathi: 'mr',
  gujarati: 'gu',
  punjabi: 'pa',
  kannada: 'kn',
  malayalam: 'ml',
  urdu: 'ur',
  portuguese: 'pt',
  italian: 'it',
  japanese: 'ja',
  korean: 'ko',
  chinese: 'zh',
  mandarin: 'zh',
  arabic: 'ar',
  russian: 'ru',
  dutch: 'nl',
  swedish: 'sv',
  turkish: 'tr',
  vietnamese: 'vi',
  thai: 'th',
  indonesian: 'id',
};

/**
 * Own-key table lookup. Transcripts are untrusted text: a plain
 * `table[key]` / `key in table` also matches Object.prototype members,
 * so saying "constructor" used to return the Object constructor as an
 * Intent and "__proto__" returned Object.prototype — neither has a
 * `type`, and parseNumber("constructor") returned a string. Every
 * transcript-keyed table in this module goes through here.
 */
function ownValue<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, key)
    ? table[key]
    : undefined;
}

/** Resolve a spoken language name or ISO code to an ISO code, or undefined. */
export function resolveLanguageName(name: string): string | undefined {
  const key = name.trim().toLowerCase();
  const named = ownValue(LANGUAGE_NAMES, key);
  if (named) {
    return named;
  }
  // Accept a bare ISO code ("translate to hi") when it is one we know.
  if (/^[a-z]{2,3}$/.test(key) && Object.values(LANGUAGE_NAMES).includes(key)) {
    return key;
  }
  return undefined;
}

/**
  * Hindi command words — exact Hindi phrase -> existing intent.
  *
  * Command words only, not translation: a Hindi speaker says "सहेजो" and
  * the editor saves, the same as English "save". Translation pairs
  * (Hindi speech -> English speech) live separately in gradium.ts.
  * Both common spellings are listed where they differ (फ़ाइल/फाइल,
  * पाँच/पांच); parameterized commands (open a file by name, go to a line)
  * are regexes in parseVoiceCommand below, not entries here.
  */
export const HINDI_COMMANDS: Record<string, Intent> = {
  // Save / run / stop / close
  सहेजो: { type: 'save' },
  'सहेज लो': { type: 'save' },
  'सेव करो': { type: 'save' },
  'सेव कर दो': { type: 'save' },
  'फ़ाइल सहेजो': { type: 'save' },
  'फाइल सहेजो': { type: 'save' },
  'फ़ाइल को सहेजो': { type: 'save' },
  'फाइल को सहेजो': { type: 'save' },
  'इसे सहेजो': { type: 'save' },
  चलाओ: { type: 'run' },
  'रन करो': { type: 'run' },
  'रन कर दो': { type: 'run' },
  'इसे चलाओ': { type: 'run' },
  'इसे रन करो': { type: 'run' },
  'कोड चलाओ': { type: 'run' },
  'प्रोग्राम चलाओ': { type: 'run' },
  'टेस्ट चलाओ': { type: 'runTests' },
  'टेस्ट करो': { type: 'runTests' },
  'टेस्ट बनाओ': { type: 'generateTests' },
  'इस फंक्शन के लिए टेस्ट बनाओ': { type: 'generateTests' },  'टेस्ट्स चलाओ': { type: 'runTests' },  'बिल्ड करो': { type: 'build' },
  'प्रोजेक्ट बिल्ड करो': { type: 'build' },
  रुको: { type: 'stopListening' },
  'रुक जाओ': { type: 'stopListening' },
  'रुकिए': { type: 'stopListening' },
  'अब रुको': { type: 'stopListening' },
  'बस करो': { type: 'stopListening' },
  'सुनना बंद करो': { type: 'stopListening' },
  'सुनना रोक दो': { type: 'stopListening' },
  'सुनना बंद': { type: 'stopListening' },
  'बोलना बंद करो': { type: 'stopSpeaking' },
  'बोलना रोक दो': { type: 'stopSpeaking' },
  'पढ़ना बंद करो': { type: 'stopSpeaking' },
  'चुप करो': { type: 'stopSpeaking' },
  'चुप रहो': { type: 'stopSpeaking' },
  'चुप हो जाओ': { type: 'stopSpeaking' },
  'बंद करो': { type: 'closeEditor' },
  'फ़ाइल बंद करो': { type: 'closeEditor' },
  'फाइल बंद करो': { type: 'closeEditor' },
  'फ़ाइल को बंद करो': { type: 'closeEditor' },
  'फाइल को बंद करो': { type: 'closeEditor' },
  'एडिटर बंद करो': { type: 'closeEditor' },
  'इसे बंद करो': { type: 'closeEditor' },
  // Reading
  'लाइन पढ़ो': { type: 'readLine' },
  'यह लाइन पढ़ो': { type: 'readLine' },
  'इस लाइन को पढ़ो': { type: 'readLine' },
  'वर्तमान लाइन पढ़ो': { type: 'readLine' },
  'यह लाइन क्या है': { type: 'readLine' },
  'चयन पढ़ो': { type: 'readSelection' },
  'चुने हुए को पढ़ो': { type: 'readSelection' },
  'यह पढ़ो': { type: 'readSelection' },
  'इसे पढ़ो': { type: 'readSelection' },
  // Where am I / spell-check / selection
  'मैं कहाँ हूँ': { type: 'whereAmI' },
  'मैं कहां हूं': { type: 'whereAmI' },
  'मैं किस फंक्शन में हूँ': { type: 'whereAmI' },
  'मैं किस फ़ाइल में हूँ': { type: 'whereAmI' },
  'मैं किस फाइल में हूँ': { type: 'whereAmI' },
  'इस शब्द की वर्तनी बताओ': { type: 'spellWord' },
  'यह शब्द कैसे लिखा है': { type: 'spellWord' },
  'शब्द की वर्तनी': { type: 'spellWord' },
  'अक्षर अक्षर पढ़ो': { type: 'readCharacters' },
  'एक एक अक्षर पढ़ो': { type: 'readCharacters' },
  'अक्षर दर अक्षर पढ़ो': { type: 'readCharacters' },
  'क्या चुना है': { type: 'whatIsSelected' },
  'क्या चयनित है': { type: 'whatIsSelected' },
  'चयन क्या है': { type: 'whatIsSelected' },
  'फ़ाइल पढ़ो': { type: 'readFile' },
  'फाइल पढ़ो': { type: 'readFile' },
  'पूरी फ़ाइल पढ़ो': { type: 'readFile' },
  'पूरी फाइल पढ़ो': { type: 'readFile' },
  'सारी फ़ाइल पढ़ो': { type: 'readFile' },
  'सारी फाइल पढ़ो': { type: 'readFile' },
  'आगे पढ़ो': { type: 'continueReading' },
  'पढ़ते रहो': { type: 'continueReading' },
  'और पढ़ो': { type: 'continueReading' },
  'पढ़ना जारी रखो': { type: 'continueReading' },
  // Errors
  'गलतियाँ पढ़ो': { type: 'readProblems' },
  'गलतियां पढ़ो': { type: 'readProblems' },
  'समस्याएँ पढ़ो': { type: 'readProblems' },
  'समस्याएं पढ़ो': { type: 'readProblems' },
  'त्रुटियाँ पढ़ो': { type: 'readProblems' },
  'त्रुटियां पढ़ो': { type: 'readProblems' },
  'एरर पढ़ो': { type: 'readProblems' },
  'क्या गलत है': { type: 'readProblems' },
  'क्या गलत हुआ': { type: 'readProblems' },
  'क्या गड़बड़ है': { type: 'readProblems' },
  'अगली गलती': { type: 'nextError' },
  'अगली समस्या': { type: 'nextError' },
  'अगली त्रुटि': { type: 'nextError' },
  'अगला एरर': { type: 'nextError' },
  'पिछली गलती': { type: 'prevError' },
  'पिछली समस्या': { type: 'prevError' },
  'पिछली त्रुटि': { type: 'prevError' },
  'पिछला एरर': { type: 'prevError' },
  'गलतियों की सूची': { type: 'listErrors', scope: 'file' },
  'इस फ़ाइल की गलतियाँ बताओ': { type: 'listErrors', scope: 'file' },
  'इस फाइल की गलतियां बताओ': { type: 'listErrors', scope: 'file' },
  'पूरे प्रोजेक्ट की गलतियाँ बताओ': { type: 'listErrors', scope: 'workspace' },
  'पूरे प्रोजेक्ट की गलतियां बताओ': { type: 'listErrors', scope: 'workspace' },
  'वर्कस्पेस की गलतियाँ बताओ': { type: 'listErrors', scope: 'workspace' },
  'सारी गलतियाँ बताओ': { type: 'listErrors', scope: 'workspace' },
  'पहली गलती': { type: 'firstError' },
  'पहला एरर': { type: 'firstError' },
  'आखिरी गलती': { type: 'lastError' },
  'अंतिम गलती': { type: 'lastError' },
  'आखिरी एरर': { type: 'lastError' },
  // Terminal
  'टर्मिनल पढ़ो': { type: 'readTerminal' },
  'टर्मिनल में क्या हुआ': { type: 'readTerminal' },
  'टर्मिनल क्या बोला': { type: 'readTerminal' },
  'पूरा टर्मिनल पढ़ो': { type: 'readTerminalAll' },
  'सारा टर्मिनल पढ़ो': { type: 'readTerminalAll' },
  'टर्मिनल खोलो': { type: 'showTerminal' },
  'टर्मिनल दिखाओ': { type: 'showTerminal' },
  'टर्मिनलों की सूची': { type: 'listTerminals' },
  'कौन से टर्मिनल खुले हैं': { type: 'listTerminals' },
  'कितने टर्मिनल खुले हैं': { type: 'listTerminals' },
  'आखिरी टर्मिनल आउटपुट पढ़ो': { type: 'readLastTerminalOutput' },
  'पिछला आउटपुट पढ़ो': { type: 'readLastTerminalOutput' },
  'आखिरी आउटपुट क्या था': { type: 'readLastTerminalOutput' },
  'टर्मिनल बंद करो': { type: 'killTerminal' },
  'टर्मिनल मारो': { type: 'killTerminal' },
  'हाँ चलाओ': { type: 'confirmTerminalCommand' },
  'मत चलाओ': { type: 'cancelTerminalCommand' },
  'हाँ बंद करो': { type: 'confirmKillTerminal' },
  'बंद मत करो': { type: 'cancelKillTerminal' },
  'साइडबार दिखाओ': { type: 'toggleSidebar' },
  'साइडबार छिपाओ': { type: 'toggleSidebar' },
  'फ़ाइल एक्सप्लोरर दिखाओ': { type: 'toggleSidebar' },
  'फाइल एक्सप्लोरर दिखाओ': { type: 'toggleSidebar' },
  'पैनल दिखाओ': { type: 'togglePanel' },
  'पैनल छिपाओ': { type: 'togglePanel' },
  // Test results
  'टेस्ट रिजल्ट पढ़ो': { type: 'readTestResults' },
  'टेस्ट का नतीजा बताओ': { type: 'readTestResults' },
  'कौन से टेस्ट फेल हुए': { type: 'readTestResults' },
  // Test runner: this file / rerun failed / summary history / confirm.
  // Parameterized forms (a named file or test) are regexes below.
  'इस फ़ाइल में टेस्ट चलाओ': { type: 'runTestsInFile' },
  'इस फाइल में टेस्ट चलाओ': { type: 'runTestsInFile' },
  'इस फ़ाइल के टेस्ट चलाओ': { type: 'runTestsInFile' },
  'इस फाइल के टेस्ट चलाओ': { type: 'runTestsInFile' },
  'फेल हुए टेस्ट फिर चलाओ': { type: 'rerunFailedTests' },
  'फेल टेस्ट फिर चलाओ': { type: 'rerunFailedTests' },
  'असफल टेस्ट फिर चलाओ': { type: 'rerunFailedTests' },
  'टेस्ट इतिहास बताओ': { type: 'testSummaryHistory' },
  'टेस्ट का इतिहास': { type: 'testSummaryHistory' },
  'टेस्ट सारांश इतिहास': { type: 'testSummaryHistory' },
  'पिछले टेस्ट रिजल्ट बताओ': { type: 'testSummaryHistory' },
  'हाँ टेस्ट चलाओ': { type: 'confirmTestCommand' },
  'टेस्ट मत चलाओ': { type: 'cancelTestCommand' },
  // Git
  'गिट स्टेटस': { type: 'gitStatus' },
  'क्या बदला है': { type: 'gitStatus' },
  'बदलाव दिखाओ': { type: 'gitStatus' },
  'किस ब्रांच पर हूँ': { type: 'gitBranch' },
  'करंट ब्रांच क्या है': { type: 'gitBranch' },
  'पुश करो': { type: 'gitPush' },
  'गिट पुश करो': { type: 'gitPush' },
  'गिट स्टेटस विस्तार से': { type: 'gitStatusDetailed' },
  'विस्तृत गिट स्टेटस': { type: 'gitStatusDetailed' },
  'बदलाव विस्तार से बताओ': { type: 'gitStatusDetailed' },
  'डिफ़ का सारांश': { type: 'gitDiffSummary' },
  'डिफ का सारांश': { type: 'gitDiffSummary' },
  'कितनी लाइनें बदलीं': { type: 'gitDiffSummary' },
  'ब्रांच की सूची': { type: 'gitListBranches' },
  'ब्रांचेस दिखाओ': { type: 'gitListBranches' },
  'सारी ब्रांच दिखाओ': { type: 'gitListBranches' },
  'स्टैश की सूची': { type: 'gitStashList' },
  'स्टैश दिखाओ': { type: 'gitStashList' },
  'क्या स्टैश है': { type: 'gitStashList' },
  'पिछले कमिट दिखाओ': { type: 'gitLastCommits' },
  'आखिरी कमिट दिखाओ': { type: 'gitLastCommits' },
  // Diff review
  'बदलाव देखो': { type: 'reviewDiff' },
  'डिफ़ देखो': { type: 'reviewDiff' },
  'डिफ देखो': { type: 'reviewDiff' },
  'अगला बदलाव': { type: 'nextDiffHunk' },
  'अगला हंक': { type: 'nextDiffHunk' },
  'पिछला बदलाव': { type: 'prevDiffHunk' },
  'पिछला हंक': { type: 'prevDiffHunk' },
  'इस बदलाव को रखो': { type: 'approveDiffHunk' },
  'बदलाव मंज़ूर करो': { type: 'approveDiffHunk' },
  'यह बदलाव हटाओ': { type: 'undoDiffHunk' },
  'बदलाव वापस लो': { type: 'undoDiffHunk' },
  // Debugging
  'ब्रेकपॉइंट लगाओ': { type: 'setBreakpoint' },
  'ब्रेकपॉइंट यहाँ लगाओ': { type: 'setBreakpoint' },
  'ब्रेकपॉइंट हटाओ': { type: 'removeBreakpoint' },
  'ब्रेकपॉइंट दिखाओ': { type: 'listBreakpoints' },
  'ब्रेकपॉइंट्स की सूची': { type: 'listBreakpoints' },
  'डीबग करो': { type: 'startDebugging' },
  'डीबगिंग शुरू करो': { type: 'startDebugging' },
  डीबग: { type: 'startDebugging' },
  'डीबगिंग बंद करो': { type: 'stopDebugging' },
  'डीबगिंग रोको': { type: 'stopDebugging' },
  'स्टेप ओवर': { type: 'debugStep', step: 'over' },
  'स्टेप इन': { type: 'debugStep', step: 'into' },
  'स्टेप आउट': { type: 'debugStep', step: 'out' },
  'जारी रखो': { type: 'debugContinue' },
  'डीबगिंग जारी रखो': { type: 'debugContinue' },
  'ब्रेकपॉइंट टॉगल करो': { type: 'toggleBreakpoint' },
  'ब्रेकपॉइंट चालू करो': { type: 'enableBreakpoint' },
  'ब्रेकपॉइंट बंद करो': { type: 'disableBreakpoint' },
  'सारे ब्रेकपॉइंट हटाओ': { type: 'removeAllBreakpoints' },
  'सभी ब्रेकपॉइंट हटाओ': { type: 'removeAllBreakpoints' },
  'डीबगिंग पॉज़ करो': { type: 'debugPause' },
  'प्रोग्राम रोको': { type: 'debugPause' },
  'डीबगिंग फिर से शुरू करो': { type: 'debugRestart' },
  'कॉल स्टैक दिखाओ': { type: 'debugCallStack' },
  'कॉल स्टैक सुनाओ': { type: 'debugCallStack' },
  'मैं कहाँ रुका हूँ': { type: 'debugCallStack' },
  'वैरिएबल दिखाओ': { type: 'debugVariables' },
  'वैरिएबल्स की सूची': { type: 'debugVariables' },
  'वैरिएबल सुनाओ': { type: 'debugVariables' },
  'वॉच लिस्ट दिखाओ': { type: 'listWatch' },
  'वॉच लिस्ट सुनाओ': { type: 'listWatch' },
  'वॉच लिस्ट साफ़ करो': { type: 'clearWatch' },
  'फंक्शन के अंदर जाओ': { type: 'debugStep', step: 'into' },
  'फंक्शन से बाहर आओ': { type: 'debugStep', step: 'out' },
  // Understand: outline, explain, usages, errors
  'इस फ़ाइल में क्या है': { type: 'fileOutline' },
  'इस फाइल में क्या है': { type: 'fileOutline' },
  'फंक्शन्स की सूची': { type: 'listFunctions' },
  'फ़ंक्शन्स की सूची': { type: 'listFunctions' },
  'फंक्शन की सूची': { type: 'listFunctions' },
  'क्लासेस की सूची': { type: 'listClasses' },
  'क्लास की सूची': { type: 'listClasses' },
  'अगला फंक्शन': { type: 'nextFunction' },
  'अगला फ़ंक्शन': { type: 'nextFunction' },
  'पिछला फंक्शन': { type: 'prevFunction' },
  'पिछला फ़ंक्शन': { type: 'prevFunction' },
  'अगली क्लास': { type: 'nextClass' },
  'पिछली क्लास': { type: 'prevClass' },
  'इस फाइल की रूपरेखा': { type: 'fileOutline' },
  'इस फ़ाइल की रूपरेखा': { type: 'fileOutline' },
  'फाइल की रूपरेखा': { type: 'fileOutline' },
  'रूपरेखा सुनाओ': { type: 'fileOutline' },
  'आउटलाइन सुनाओ': { type: 'fileOutline' },
  'यह फंक्शन क्या करता है': { type: 'explainFunction' },
  'यह क्या करता है': { type: 'explainFunction' },
  'यह कहाँ इस्तेमाल होता है': { type: 'findUsages' },
  'यह कहाँ उपयोग होता है': { type: 'findUsages' },
  'इस एरर का क्या मतलब है': { type: 'explainError' },
  'इस गलती का क्या मतलब है': { type: 'explainError' },
  'वर्तमान गलती समझाओ': { type: 'explainError' },
  'यह गलती समझाओ': { type: 'explainError' },
  'एआई से इस एरर को समझाओ': { type: 'askMuseAboutError' },
  'एआई से यह गलती समझाओ': { type: 'askMuseAboutError' },
  // Translation / voice clone / Muse
  'अनुवाद शुरू करो': { type: 'startTranslation' },
  'अनुवाद बंद करो': { type: 'stopTranslation' },
  'मेरी आवाज़ क्लोन करो': { type: 'cloneVoice' },
  'आवाज़ क्लोन करो': { type: 'cloneVoice' },
  'म्यूज़ से समझाओ': { type: 'explainWithMuse' },
  'म्यूज़ से इस एरर के बारे में पूछो': { type: 'askMuseAboutError' },
  // Taught commands
  'मुझे कमांड सिखाओ': { type: 'teachCommand' },
  'मेरे कमांड क्या हैं': { type: 'listMacros' },
  // Display / accessibility
  'हाई कंट्रास्ट चालू करो': { type: 'highContrastOn' },
  'हाई कंट्रास्ट बंद करो': { type: 'highContrastOff' },
  'टेक्स्ट बड़ा करो': { type: 'fontSizeBigger' },
  'टेक्स्ट छोटा करो': { type: 'fontSizeSmaller' },
  'वर्ड रैप चालू करो': { type: 'wordWrapOn' },
  'वर्ड रैप बंद करो': { type: 'wordWrapOff' },
  'स्क्रीन रीडर चालू करो': { type: 'screenReaderOn' },
  'स्क्रीन रीडर बंद करो': { type: 'screenReaderOff' },
  // Settings by voice
  'मेरी सेटिंग्स पढ़ो': { type: 'readSettings' },
  'सेटिंग्स पढ़ो': { type: 'readSettings' },
  'सेटिंग्स क्या हैं': { type: 'readSettings' },
  'मेरी सेटिंग्स क्या हैं': { type: 'readSettings' },
  'कम बोलो': { type: 'setVerbosity', verbosity: 'brief' },
  'छोटा बोलो': { type: 'setVerbosity', verbosity: 'brief' },
  'सामान्य बोलो': { type: 'setVerbosity', verbosity: 'normal' },
  'तेज़ बोलो': { type: 'speechRateFaster' },
  'तेज बोलो': { type: 'speechRateFaster' },
  'धीरे बोलो': { type: 'speechRateSlower' },
  'डार्क थीम': { type: 'setTheme', theme: 'dark' },
  'डार्क थीम करो': { type: 'setTheme', theme: 'dark' },
  'लाइट थीम': { type: 'setTheme', theme: 'light' },
  'लाइट थीम करो': { type: 'setTheme', theme: 'light' },
  'भाषा हिंदी करो': { type: 'setLanguage', language: 'hi' },
  'हिंदी में बोलो': { type: 'setLanguage', language: 'hi' },
  'भाषा अंग्रेज़ी करो': { type: 'setLanguage', language: 'en' },
  'भाषा अंग्रेजी करो': { type: 'setLanguage', language: 'en' },
  'अंग्रेज़ी में बोलो': { type: 'setLanguage', language: 'en' },
  'ब्रेल के लिए पढ़ो': { type: 'readForBraille' },
  'ब्रेल दिखाओ': { type: 'showBraille' },
  'ब्रेल आगे': { type: 'braillePanForward' },
  'ब्रेल पीछे': { type: 'braillePanBack' },
  // Packages by voice (parameterized install is a regex below)
  'डिपेंडेंसी दिखाओ': { type: 'listDependencies', kind: 'all' },
  'डिपेंडेंसीज़ दिखाओ': { type: 'listDependencies', kind: 'all' },
  'निर्भरताएँ दिखाओ': { type: 'listDependencies', kind: 'all' },
  'पैकेज दिखाओ': { type: 'listDependencies', kind: 'all' },
  'देव डिपेंडेंसी दिखाओ': { type: 'listDependencies', kind: 'devDependencies' },
  'स्क्रिप्ट दिखाओ': { type: 'listPackageScripts' },
  'स्क्रिप्ट्स दिखाओ': { type: 'listPackageScripts' },
  'पैकेज स्क्रिप्ट दिखाओ': { type: 'listPackageScripts' },
  'पुराने पैकेज चेक करो': { type: 'checkOutdatedPackages' },
  'कौन से पैकेज पुराने हैं': { type: 'checkOutdatedPackages' },
  'पैकेज अपडेट चेक करो': { type: 'checkOutdatedPackages' },
  'हाँ इंस्टॉल करो': { type: 'confirmInstallPackage' },
  'इंस्टॉल पक्का करो': { type: 'confirmInstallPackage' },
  'इंस्टॉल मत करो': { type: 'cancelInstallPackage' },
  'इंस्टॉल रद्द करो': { type: 'cancelInstallPackage' },
  // Tasks and scripts by voice (named forms are regexes below)
  'टास्क दिखाओ': { type: 'listTasks' },
  'टास्क्स दिखाओ': { type: 'listTasks' },
  'टास्क की सूची': { type: 'listTasks' },
  'कौन से टास्क हैं': { type: 'listTasks' },
  'टास्क और स्क्रिप्ट दिखाओ': { type: 'listTasks' },
  'टास्क बंद करो': { type: 'stopTask' },
  'टास्क रोको': { type: 'stopTask' },
  'चलता टास्क बंद करो': { type: 'stopTask' },
  'बिल्ड बंद करो': { type: 'stopTask', name: 'build' },
  'बिल्ड रोको': { type: 'stopTask', name: 'build' },
  'हाँ टास्क चलाओ': { type: 'confirmRunTask' },
  'टास्क मत चलाओ': { type: 'cancelRunTask' },
  // Comments / TODOs / docstrings (parameterized forms are regexes)
  'टूडू सूची': { type: 'listTodos', scope: 'file' },
  'टूडू की सूची': { type: 'listTodos', scope: 'file' },
  'मेरे टूडू पढ़ो': { type: 'listTodos', scope: 'file' },
  'टूडू पढ़ो': { type: 'listTodos', scope: 'file' },
  'इस फ़ाइल के टूडू पढ़ो': { type: 'listTodos', scope: 'file' },
  'पूरे प्रोजेक्ट के टूडू पढ़ो': { type: 'listTodos', scope: 'workspace' },
  'वर्कस्पेस के टूडू पढ़ो': { type: 'listTodos', scope: 'workspace' },
  'टूडू जोड़ो': { type: 'addTodo' },
  'डॉकस्ट्रिंग जोड़ो': { type: 'addDocstring' },
  'इस फ़ंक्शन के लिए डॉकस्ट्रिंग जोड़ो': { type: 'addDocstring' },
  'इस फंक्शन के लिए डॉकस्ट्रिंग जोड़ो': { type: 'addDocstring' },
  'फ़ंक्शन का डॉकस्ट्रिंग बनाओ': { type: 'addDocstring' },
  // Selection / line editing (delete only proposes; yes confirms)
  'यह लाइन चुनो': { type: 'selectThisLine' },
  'इस लाइन को चुनो': { type: 'selectThisLine' },
  'वर्तमान लाइन चुनो': { type: 'selectThisLine' },
  'यह फ़ंक्शन चुनो': { type: 'selectThisFunction' },
  'यह फंक्शन चुनो': { type: 'selectThisFunction' },
  'इस फ़ंक्शन को चुनो': { type: 'selectThisFunction' },
  'इस फंक्शन को चुनो': { type: 'selectThisFunction' },
  'फ़ंक्शन चुनो': { type: 'selectThisFunction' },
  'फंक्शन चुनो': { type: 'selectThisFunction' },
  'यह ब्लॉक चुनो': { type: 'selectThisBlock' },
  'इस ब्लॉक को चुनो': { type: 'selectThisBlock' },
  'ब्लॉक चुनो': { type: 'selectThisBlock' },
  'यह लाइन हटाओ': { type: 'deleteLine' },
  'इस लाइन को हटाओ': { type: 'deleteLine' },
  'लाइन हटाओ': { type: 'deleteLine' },
  'चुनी हुई लाइनें हटाओ': { type: 'deleteLine' },
  'हाँ लाइन हटाओ': { type: 'confirmDeleteLine' },
  'लाइन हटाना पक्का करो': { type: 'confirmDeleteLine' },
  'लाइन मत हटाओ': { type: 'cancelDeleteLine' },
  'लाइन हटाना रद्द करो': { type: 'cancelDeleteLine' },
  'यह लाइन दोहराओ': { type: 'duplicateLine' },
  'इस लाइन को दोहराओ': { type: 'duplicateLine' },
  'लाइन दोहराओ': { type: 'duplicateLine' },
  'यह लाइन डुप्लिकेट करो': { type: 'duplicateLine' },
  'लाइन डुप्लिकेट करो': { type: 'duplicateLine' },
  'लाइन ऊपर ले जाओ': { type: 'moveLine', direction: 'up' },
  'यह लाइन ऊपर ले जाओ': { type: 'moveLine', direction: 'up' },
  'लाइन ऊपर खिसकाओ': { type: 'moveLine', direction: 'up' },
  'लाइन नीचे ले जाओ': { type: 'moveLine', direction: 'down' },
  'यह लाइन नीचे ले जाओ': { type: 'moveLine', direction: 'down' },
  'लाइन नीचे खिसकाओ': { type: 'moveLine', direction: 'down' },
  'कमेंट टॉगल करो': { type: 'toggleComment' },
  'टिप्पणी टॉगल करो': { type: 'toggleComment' },
  'यह लाइन कमेंट करो': { type: 'toggleComment' },
  'इस लाइन को कमेंट करो': { type: 'toggleComment' },
  'लाइन कमेंट करो': { type: 'toggleComment' },
  'इंडेंट करो': { type: 'indentLines', direction: 'indent' },
  'लाइन इंडेंट करो': { type: 'indentLines', direction: 'indent' },
  'इंडेंट बढ़ाओ': { type: 'indentLines', direction: 'indent' },
  'आउटडेंट करो': { type: 'indentLines', direction: 'outdent' },
  'लाइन आउटडेंट करो': { type: 'indentLines', direction: 'outdent' },
  'इंडेंट घटाओ': { type: 'indentLines', direction: 'outdent' },
  // Tabs / editor windows (parameterized switch/close are regexes)
  'खुली फ़ाइलें दिखाओ': { type: 'listOpenTabs' },
  'खुली फाइलें दिखाओ': { type: 'listOpenTabs' },
  'कौन सी फ़ाइलें खुली हैं': { type: 'listOpenTabs' },
  'कितने टैब खुले हैं': { type: 'listOpenTabs' },
  'टैब दिखाओ': { type: 'listOpenTabs' },
  'टैब की सूची': { type: 'listOpenTabs' },
  'खुले टैब दिखाओ': { type: 'listOpenTabs' },
  'अगला टैब': { type: 'nextTab' },
  'पिछला टैब': { type: 'prevTab' },
  'टैब बंद करो': { type: 'closeTab' },
  'यह टैब बंद करो': { type: 'closeTab' },
  'हाँ टैब बंद करो': { type: 'confirmCloseTab' },
  'बिना सहेजे बंद करो': { type: 'confirmCloseTab' },
  'टैब बंद मत करो': { type: 'cancelCloseTab' },
  'टैब रहने दो': { type: 'cancelCloseTab' },
  'एडिटर बांटो': { type: 'splitEditor', direction: 'right' },
  'एडिटर दाएं बांटो': { type: 'splitEditor', direction: 'right' },
  'एडिटर नीचे बांटो': { type: 'splitEditor', direction: 'down' },
  'स्क्रीन बांटो': { type: 'splitEditor', direction: 'right' },
  'दूसरे एडिटर पर जाओ': { type: 'focusOtherGroup' },
  'दूसरी विंडो पर जाओ': { type: 'focusOtherGroup' },
  'दूसरे ग्रुप पर जाओ': { type: 'focusOtherGroup' },
  // AI selection explain / fix preview (confirm applies, cancel drops)
  'चुना हुआ कोड समझाओ': { type: 'explainSelection' },
  'सेलेक्शन समझाओ': { type: 'explainSelection' },
  'चयन समझाओ': { type: 'explainSelection' },
  'चुना हुआ कोड आसान करो': { type: 'simplifySelection' },
  'सेलेक्शन आसान करो': { type: 'simplifySelection' },
  'कोड सरल करो': { type: 'simplifySelection' },
  'एरर हैंडलिंग जोड़ो': { type: 'addErrorHandling' },
  'इसमें एरर हैंडलिंग जोड़ो': { type: 'addErrorHandling' },
  'टेस्ट का प्रीव्यू दिखाओ': { type: 'generateTestsPreview' },
  'इस फंक्शन के टेस्ट पहले दिखाओ': { type: 'generateTestsPreview' },
  'इस फ़ंक्शन के टेस्ट पहले दिखाओ': { type: 'generateTestsPreview' },
  'प्रीव्यू पक्का करो': { type: 'confirmAiPreview' },
  'हाँ प्रीव्यू लगाओ': { type: 'confirmAiPreview' },
  'प्रीव्यू रद्द करो': { type: 'cancelAiPreview' },
  'प्रीव्यू मत लगाओ': { type: 'cancelAiPreview' },
  // Bookmarks + clipboard
  'बुकमार्क लगाओ': { type: 'addBookmark' },
  'यहाँ बुकमार्क लगाओ': { type: 'addBookmark' },
  'यहां बुकमार्क लगाओ': { type: 'addBookmark' },
  'इस लाइन पर बुकमार्क लगाओ': { type: 'addBookmark' },
  'बुकमार्क दिखाओ': { type: 'listBookmarks' },
  'बुकमार्क की सूची': { type: 'listBookmarks' },
  'मेरे बुकमार्क': { type: 'listBookmarks' },
  'बुकमार्क हटाओ': { type: 'deleteBookmark' },
  'यह बुकमार्क हटाओ': { type: 'deleteBookmark' },
  'यह लाइन कॉपी करो': { type: 'copyLine' },
  'लाइन कॉपी करो': { type: 'copyLine' },
  'इस लाइन को कॉपी करो': { type: 'copyLine' },
  'चयन कॉपी करो': { type: 'copySelection' },
  'चुना हुआ कॉपी करो': { type: 'copySelection' },
  'इसे कॉपी करो': { type: 'copySelection' },
  'क्लिपबोर्ड पढ़ो': { type: 'readClipboard' },
  'क्लिपबोर्ड में क्या है': { type: 'readClipboard' },
  'क्लिपबोर्ड चिपकाओ': { type: 'pasteClipboard' },
  'पेस्ट करो': { type: 'pasteClipboard' },
  'यहाँ चिपकाओ': { type: 'pasteClipboard' },
  'यहां चिपकाओ': { type: 'pasteClipboard' },
  'हाँ पेस्ट करो': { type: 'confirmPaste' },
  'पेस्ट मत करो': { type: 'cancelPaste' },
  'पेस्ट रद्द करो': { type: 'cancelPaste' },
  // Voice notes / journal (parameterized forms are regexes below)
  'नोट जोड़ो': { type: 'addNote' },
  'नोट लिखो': { type: 'addNote' },
  'मेरे नोट': { type: 'listNotes' },
  'नोट दिखाओ': { type: 'listNotes' },
  'नोट की सूची': { type: 'listNotes' },
  'जर्नल दिखाओ': { type: 'listNotes' },
  'इस फ़ाइल के नोट': { type: 'listNotes', scope: 'file' },
  'इस फाइल के नोट': { type: 'listNotes', scope: 'file' },
  'इस लाइन के नोट': { type: 'listNotes', scope: 'line' },
  'नोट पढ़ो': { type: 'readNote', latest: true },
  'आखिरी नोट पढ़ो': { type: 'readNote', latest: true },
  'इस लाइन का नोट पढ़ो': { type: 'readNote', thisLine: true },
  'आखिरी नोट हटाओ': { type: 'deleteNote', latest: true },
  'इस लाइन का नोट हटाओ': { type: 'deleteNote', thisLine: true },
  // Workspace summary (spoken back in Hindi)
  'प्रोजेक्ट का सारांश': { type: 'workspaceSummary', language: 'hi' },
  'प्रोजेक्ट सारांश सुनाओ': { type: 'workspaceSummary', language: 'hi' },
  'प्रोजेक्ट का सारांश सुनाओ': { type: 'workspaceSummary', language: 'hi' },
  'प्रोजेक्ट सारांश बताओ': { type: 'workspaceSummary', language: 'hi' },
  'वर्कस्पेस का सारांश': { type: 'workspaceSummary', language: 'hi' },
  'वर्कस्पेस सारांश सुनाओ': { type: 'workspaceSummary', language: 'hi' },
  'वर्कस्पेस का सारांश सुनाओ': { type: 'workspaceSummary', language: 'hi' },
  'इस प्रोजेक्ट के बारे में बताओ': { type: 'workspaceSummary', language: 'hi' },
  'प्रोजेक्ट की जानकारी दो': { type: 'workspaceSummary', language: 'hi' },
  // File explorer: list / recent / delete-this / confirm-cancel.
  // Parameterized forms (create, rename, delete by name, list in a
  // folder) are regexes in parseVoiceCommand, like open-by-name.
  'फ़ाइलें दिखाओ': { type: 'listFiles' },
  'फाइलें दिखाओ': { type: 'listFiles' },
  'फ़ाइलों की सूची': { type: 'listFiles' },
  'फाइलों की सूची': { type: 'listFiles' },
  'फ़ोल्डर दिखाओ': { type: 'listFolders' },
  'फोल्डर दिखाओ': { type: 'listFolders' },
  'फ़ोल्डरों की सूची': { type: 'listFolders' },
  'हाल की फ़ाइलें': { type: 'recentFiles' },
  'हाल की फाइलें': { type: 'recentFiles' },
  'हाल की फ़ाइलें दिखाओ': { type: 'recentFiles' },
  'पिछली फ़ाइल खोलो': { type: 'openRecentFile' },
  'पिछली फाइल खोलो': { type: 'openRecentFile' },
  'फ़ाइल हटाओ': { type: 'deleteFile' },
  'फाइल हटाओ': { type: 'deleteFile' },
  'यह फ़ाइल हटाओ': { type: 'deleteFile' },
  'यह फाइल हटाओ': { type: 'deleteFile' },
  'हाँ हटाओ': { type: 'confirmFileOperation' },
  'हाँ बनाओ': { type: 'confirmFileOperation' },
  'मत हटाओ': { type: 'cancelFileOperation' },
  'फ़ाइल ऑपरेशन रद्द करो': { type: 'cancelFileOperation' },
  // Voice search: walk / count matches, confirm or cancel a
  // previewed replace. Parameterized find/count/replace are regexes
  // in parseVoiceCommand, like open-by-name.
  'अगला मैच': { type: 'nextMatch' },
  'अगला मिलान': { type: 'nextMatch' },
  'पिछला मैच': { type: 'prevMatch' },
  'पिछला मिलान': { type: 'prevMatch' },
  'पहला मैच': { type: 'firstMatch' },
  'आखिरी मैच': { type: 'lastMatch' },
  'अंतिम मैच': { type: 'lastMatch' },
  'कितने मैच हैं': { type: 'countMatches' },
  'मैच गिनो': { type: 'countMatches' },
  'हाँ बदल दो': { type: 'confirmReplace' },
  'बदल दो': { type: 'confirmReplace' },
  'रिप्लेस पक्का करो': { type: 'confirmReplace' },
  'मत बदलो': { type: 'cancelReplace' },
  'बदलाव रद्द करो': { type: 'cancelReplace' },
  'रिप्लेस रद्द करो': { type: 'cancelReplace' },
  // Refactor: format / organize imports / quick fixes / rename answer.
  // Parameterized rename and quick-fix choice are regexes below.
  'फॉर्मेट करो': { type: 'formatDocument' },
  'फ़ॉर्मेट करो': { type: 'formatDocument' },
  'फ़ाइल फॉर्मेट करो': { type: 'formatDocument' },
  'फाइल फॉर्मेट करो': { type: 'formatDocument' },
  'कोड फॉर्मेट करो': { type: 'formatDocument' },
  'चयन फॉर्मेट करो': { type: 'formatSelection' },
  'चुना हुआ फॉर्मेट करो': { type: 'formatSelection' },
  'इंपोर्ट ठीक करो': { type: 'organizeImports' },
  'इम्पोर्ट ठीक करो': { type: 'organizeImports' },
  'इंपोर्ट सजाओ': { type: 'organizeImports' },
  'अप्रयुक्त इंपोर्ट हटाओ': { type: 'organizeImports' },
  'क्विक फिक्स बताओ': { type: 'listQuickFixes' },
  'क्विक फिक्स की सूची': { type: 'listQuickFixes' },
  'हाँ नाम बदलो': { type: 'confirmRename' },
  'नाम बदल दो': { type: 'confirmRename' },
  'नाम मत बदलो': { type: 'cancelRename' },
  'नाम बदलना रद्द करो': { type: 'cancelRename' },
  'हाँ फिक्स लगाओ': { type: 'confirmQuickFix' },
  'फिक्स लगाओ': { type: 'confirmQuickFix' },
  'क्विक फिक्स पक्का करो': { type: 'confirmQuickFix' },
  'फिक्स मत लगाओ': { type: 'cancelQuickFix' },
  'क्विक फिक्स रद्द करो': { type: 'cancelQuickFix' },
  // Guided tutorial: start/resume, step, practice, progress, restart.
  'ट्यूटोरियल शुरू करो': { type: 'startTutorial' },
  'ट्यूटोरियल चालू करो': { type: 'startTutorial' },
  'ट्यूटोरियल जारी रखो': { type: 'startTutorial' },
  'मार्गदर्शित ट्यूटोरियल': { type: 'startTutorial' },
  ट्यूटोरियल: { type: 'startTutorial' },
  'अगला पाठ': { type: 'nextTutorialLesson' },
  'अगला लेसन': { type: 'nextTutorialLesson' },
  'पिछला पाठ': { type: 'previousTutorialLesson' },
  'पिछला लेसन': { type: 'previousTutorialLesson' },
  'पाठ दोहराओ': { type: 'repeatTutorialLesson' },
  'लेसन दोहराओ': { type: 'repeatTutorialLesson' },
  'अभ्यास बताओ': { type: 'tutorialPractice' },
  'प्रैक्टिस बताओ': { type: 'tutorialPractice' },
  'ट्यूटोरियल की प्रगति': { type: 'tutorialProgress' },
  'ट्यूटोरियल प्रगति': { type: 'tutorialProgress' },
  'ट्यूटोरियल फिर से शुरू करो': { type: 'restartTutorial' },
  'ट्यूटोरियल दोबारा शुरू करो': { type: 'restartTutorial' },
  // Snippets: list, and insert function/class/if/for/try by voice.
  'स्निपेट्स की सूची': { type: 'listSnippets' },
  'स्निपेट की सूची': { type: 'listSnippets' },
  'स्निपेट बताओ': { type: 'listSnippets' },
  'स्निपेट्स बताओ': { type: 'listSnippets' },
  'कौन से स्निपेट हैं': { type: 'listSnippets' },
  'फंक्शन डालो': { type: 'insertSnippet', kind: 'function' },
  'फ़ंक्शन डालो': { type: 'insertSnippet', kind: 'function' },
  'एक फंक्शन डालो': { type: 'insertSnippet', kind: 'function' },
  'फंक्शन लगाओ': { type: 'insertSnippet', kind: 'function' },
  'क्लास डालो': { type: 'insertSnippet', kind: 'class' },
  'एक क्लास डालो': { type: 'insertSnippet', kind: 'class' },
  'क्लास लगाओ': { type: 'insertSnippet', kind: 'class' },
  'इफ डालो': { type: 'insertSnippet', kind: 'if' },
  'एक इफ डालो': { type: 'insertSnippet', kind: 'if' },
  'इफ स्टेटमेंट डालो': { type: 'insertSnippet', kind: 'if' },
  'शर्त डालो': { type: 'insertSnippet', kind: 'if' },
  'इफ एल्स डालो': { type: 'insertSnippet', kind: 'ifElse' },
  'इफ एल्स स्टेटमेंट डालो': { type: 'insertSnippet', kind: 'ifElse' },
  'फॉर लूप डालो': { type: 'insertSnippet', kind: 'forLoop' },
  'फोर लूप डालो': { type: 'insertSnippet', kind: 'forLoop' },
  'एक फॉर लूप डालो': { type: 'insertSnippet', kind: 'forLoop' },
  'लूप डालो': { type: 'insertSnippet', kind: 'forLoop' },
  'ट्राई डालो': { type: 'insertSnippet', kind: 'tryCatch' },
  'ट्राई कैच डालो': { type: 'insertSnippet', kind: 'tryCatch' },
  'ट्राई एक्सेप्ट डालो': { type: 'insertSnippet', kind: 'tryCatch' },
  'ट्राई ब्लॉक डालो': { type: 'insertSnippet', kind: 'tryCatch' },
  'रिएक्ट कंपोनेंट डालो': { type: 'insertSnippet', kind: 'reactComponent' },
  // Session recap / undo / redo / repeat
  'मैंने क्या किया': { type: 'sessionRecap' },
  'मैंने क्या क्या किया': { type: 'sessionRecap' },
  'आज मैंने क्या किया': { type: 'sessionRecap' },
  'सेशन का सारांश': { type: 'sessionRecap' },
  'अनडू हिस्ट्री': { type: 'undoHistory' },
  'वापस लेने का इतिहास': { type: 'undoHistory' },
  अनडू: { type: 'undoEdit' },
  'अनडू करो': { type: 'undoEdit' },
  'वापस लो': { type: 'undoEdit' },
  'इसे वापस लो': { type: 'undoEdit' },
  रीडू: { type: 'redoEdit' },
  'रीडू करो': { type: 'redoEdit' },
  'वापस लाओ': { type: 'redoEdit' },
  'फिर से बोलो': { type: 'repeatAnnouncement' },
  'दोबारा बोलो': { type: 'repeatAnnouncement' },
  'फिर बोलो': { type: 'repeatAnnouncement' },
  'क्या कहा': { type: 'repeatAnnouncement' },
  'क्या बोला': { type: 'repeatAnnouncement' },
};

/**
  * Romanised Hindi (Hinglish) command words — the same intents as
  * HINDI_COMMANDS, for transcripts that spell Hindi in Latin letters.
  * This is what the offline whisper models actually produce: with
  * `-l hi` they output "Read me file kholo." (Romanised), not
  * "रीडमी फ़ाइल खोलो" (Devanagari), so the Devanagari table above
  * never matches an offline Hindi transcript. Gradium S2S returns
  * English for translated speech, so this table is mainly the offline
  * path. Spelling follows common Romanisation (kholo, padho, karo);
  * where whisper varies, both spellings are listed.
  */
export const ROMAN_HINDI_COMMANDS: Record<string, Intent> = {
  // Save / run / stop / close
  sahejo: { type: 'save' },
  'save karo': { type: 'save' },
  'file save karo': { type: 'save' },
  chalao: { type: 'run' },
  'run karo': { type: 'run' },
  'ise chalao': { type: 'run' },
  'test chalao': { type: 'runTests' },
  'test karo': { type: 'runTests' },
  'build karo': { type: 'build' },
  ruko: { type: 'stopListening' },
  'ruk jao': { type: 'stopListening' },
  'sunna band karo': { type: 'stopListening' },
  'sunna rok do': { type: 'stopListening' },
  'bolna band karo': { type: 'stopSpeaking' },
  'bolna rok do': { type: 'stopSpeaking' },
  'padhna band karo': { type: 'stopSpeaking' },
  'chup karo': { type: 'stopSpeaking' },
  'chup raho': { type: 'stopSpeaking' },
  'chup ho jao': { type: 'stopSpeaking' },
  'band karo': { type: 'closeEditor' },
  'file band karo': { type: 'closeEditor' },
  // Reading
  'line padho': { type: 'readLine' },
  'yeh line padho': { type: 'readLine' },
  'is line ko padho': { type: 'readLine' },
  'chayan padho': { type: 'readSelection' },
  'chune hue ko padho': { type: 'readSelection' },
  'main kahan hoon': { type: 'whereAmI' },
  'main kis function mein hoon': { type: 'whereAmI' },
  'is shabd ki vartani batao': { type: 'spellWord' },
  'akshar akshar padho': { type: 'readCharacters' },
  'kya chuna hai': { type: 'whatIsSelected' },
  'file padho': { type: 'readFile' },
  'poori file padho': { type: 'readFile' },
  'aage padho': { type: 'continueReading' },
  'padhte raho': { type: 'continueReading' },
  // Errors
  'galtiyan padho': { type: 'readProblems' },
  'galtiya padho': { type: 'readProblems' },
  'error padho': { type: 'readProblems' },
  'samasyaen padho': { type: 'readProblems' },
  'kya galat hai': { type: 'readProblems' },
  'agli galti': { type: 'nextError' },
  'agli samasya': { type: 'nextError' },
  'agla error': { type: 'nextError' },
  'pichli galti': { type: 'prevError' },
  'pichli samasya': { type: 'prevError' },
  'pichla error': { type: 'prevError' },
  'galtiyon ki soochi': { type: 'listErrors', scope: 'file' },
  'is file ki galtiyan batao': { type: 'listErrors', scope: 'file' },
  'poore project ki galtiyan batao': { type: 'listErrors', scope: 'workspace' },
  'workspace ki galtiyan batao': { type: 'listErrors', scope: 'workspace' },
  'saari galtiyan batao': { type: 'listErrors', scope: 'workspace' },
  'pehli galti': { type: 'firstError' },
  'aakhiri galti': { type: 'lastError' },
  // Terminal
  'terminal padho': { type: 'readTerminal' },
  'terminal kholo': { type: 'showTerminal' },
  'terminalon ki soochi': { type: 'listTerminals' },
  'kaun se terminal khule hain': { type: 'listTerminals' },
  'kitne terminal khule hain': { type: 'listTerminals' },
  'aakhiri terminal output padho': { type: 'readLastTerminalOutput' },
  'pichla output padho': { type: 'readLastTerminalOutput' },
  'aakhiri output kya tha': { type: 'readLastTerminalOutput' },
  'terminal band karo': { type: 'killTerminal' },
  'terminal kill karo': { type: 'killTerminal' },
  'haan chalao': { type: 'confirmTerminalCommand' },
  'mat chalao': { type: 'cancelTerminalCommand' },
  'haan band karo': { type: 'confirmKillTerminal' },
  'band mat karo': { type: 'cancelKillTerminal' },
  // Test runner: this file / rerun failed / history / confirm
  'is file mein test chalao': { type: 'runTestsInFile' },
  'is file ke test chalao': { type: 'runTestsInFile' },
  'fail hue test phir chalao': { type: 'rerunFailedTests' },
  'failed test phir chalao': { type: 'rerunFailedTests' },
  'test history batao': { type: 'testSummaryHistory' },
  'test ka itihaas batao': { type: 'testSummaryHistory' },
  'pichhle test result batao': { type: 'testSummaryHistory' },
  'haan test chalao': { type: 'confirmTestCommand' },
  'test mat chalao': { type: 'cancelTestCommand' },
  // Display / accessibility
  'high contrast chalu karo': { type: 'highContrastOn' },
  'high contrast band karo': { type: 'highContrastOff' },
  'text bada karo': { type: 'fontSizeBigger' },
  'text chhota karo': { type: 'fontSizeSmaller' },
  'word wrap chalu karo': { type: 'wordWrapOn' },
  'word wrap band karo': { type: 'wordWrapOff' },
  'screen reader chalu karo': { type: 'screenReaderOn' },
  'screen reader band karo': { type: 'screenReaderOff' },
  // Settings by voice
  'meri settings padho': { type: 'readSettings' },
  'settings padho': { type: 'readSettings' },
  'settings kya hain': { type: 'readSettings' },
  'meri settings kya hain': { type: 'readSettings' },
  'kam bolo': { type: 'setVerbosity', verbosity: 'brief' },
  'chhota bolo': { type: 'setVerbosity', verbosity: 'brief' },
  'normal bolo': { type: 'setVerbosity', verbosity: 'normal' },
  'tez bolo': { type: 'speechRateFaster' },
  'dheere bolo': { type: 'speechRateSlower' },
  'dark theme karo': { type: 'setTheme', theme: 'dark' },
  'light theme karo': { type: 'setTheme', theme: 'light' },
  'bhasha hindi karo': { type: 'setLanguage', language: 'hi' },
  'hindi mein bolo': { type: 'setLanguage', language: 'hi' },
  'bhasha english karo': { type: 'setLanguage', language: 'en' },
  'english mein bolo': { type: 'setLanguage', language: 'en' },
  'braille ke liye padho': { type: 'readForBraille' },
  'braille dikhao': { type: 'showBraille' },
  'braille aage': { type: 'braillePanForward' },
  'braille peechhe': { type: 'braillePanBack' },
  // Packages by voice (parameterized install is a regex below)
  'dependencies dikhao': { type: 'listDependencies', kind: 'all' },
  'package dikhao': { type: 'listDependencies', kind: 'all' },
  'dev dependencies dikhao': { type: 'listDependencies', kind: 'devDependencies' },
  'scripts dikhao': { type: 'listPackageScripts' },
  'package scripts dikhao': { type: 'listPackageScripts' },
  'purane packages check karo': { type: 'checkOutdatedPackages' },
  'kaun se packages purane hain': { type: 'checkOutdatedPackages' },
  'package updates check karo': { type: 'checkOutdatedPackages' },
  'haan install karo': { type: 'confirmInstallPackage' },
  'install pakka karo': { type: 'confirmInstallPackage' },
  'install mat karo': { type: 'cancelInstallPackage' },
  'install radd karo': { type: 'cancelInstallPackage' },
  // Tasks and scripts by voice (named forms are regexes below)
  'task dikhao': { type: 'listTasks' },
  'tasks dikhao': { type: 'listTasks' },
  'task ki soochi': { type: 'listTasks' },
  'kaun se task hain': { type: 'listTasks' },
  'task aur scripts dikhao': { type: 'listTasks' },
  'tasks aur scripts dikhao': { type: 'listTasks' },
  'task band karo': { type: 'stopTask' },
  'task rok do': { type: 'stopTask' },
  'chalta task band karo': { type: 'stopTask' },
  'build band karo': { type: 'stopTask', name: 'build' },
  'build rok do': { type: 'stopTask', name: 'build' },
  'haan task chalao': { type: 'confirmRunTask' },
  'task mat chalao': { type: 'cancelRunTask' },
  // Comments / TODOs / docstrings (parameterized forms are regexes)
  'todo soochi': { type: 'listTodos', scope: 'file' },
  'todo ki soochi': { type: 'listTodos', scope: 'file' },
  'mere todo padho': { type: 'listTodos', scope: 'file' },
  'todo padho': { type: 'listTodos', scope: 'file' },
  'is file ke todo padho': { type: 'listTodos', scope: 'file' },
  'poore project ke todo padho': { type: 'listTodos', scope: 'workspace' },
  'workspace ke todo padho': { type: 'listTodos', scope: 'workspace' },
  'todo jodo': { type: 'addTodo' },
  'docstring jodo': { type: 'addDocstring' },
  'is function ke liye docstring jodo': { type: 'addDocstring' },
  'function ka docstring banao': { type: 'addDocstring' },
  // Selection / line editing (delete only proposes; yes confirms)
  'yeh line chuno': { type: 'selectThisLine' },
  'is line ko chuno': { type: 'selectThisLine' },
  'vartamaan line chuno': { type: 'selectThisLine' },
  'yeh function chuno': { type: 'selectThisFunction' },
  'is function ko chuno': { type: 'selectThisFunction' },
  'function chuno': { type: 'selectThisFunction' },
  'yeh block chuno': { type: 'selectThisBlock' },
  'is block ko chuno': { type: 'selectThisBlock' },
  'block chuno': { type: 'selectThisBlock' },
  'yeh line hatao': { type: 'deleteLine' },
  'is line ko hatao': { type: 'deleteLine' },
  'line hatao': { type: 'deleteLine' },
  'chuni hui lines hatao': { type: 'deleteLine' },
  'haan line hatao': { type: 'confirmDeleteLine' },
  'line hatana pakka karo': { type: 'confirmDeleteLine' },
  'line mat hatao': { type: 'cancelDeleteLine' },
  'line hatana radd karo': { type: 'cancelDeleteLine' },
  'yeh line dohrao': { type: 'duplicateLine' },
  'is line ko dohrao': { type: 'duplicateLine' },
  'line dohrao': { type: 'duplicateLine' },
  'yeh line duplicate karo': { type: 'duplicateLine' },
  'line duplicate karo': { type: 'duplicateLine' },
  'line upar le jao': { type: 'moveLine', direction: 'up' },
  'yeh line upar le jao': { type: 'moveLine', direction: 'up' },
  'line upar khiskao': { type: 'moveLine', direction: 'up' },
  'line neeche le jao': { type: 'moveLine', direction: 'down' },
  'yeh line neeche le jao': { type: 'moveLine', direction: 'down' },
  'line neeche khiskao': { type: 'moveLine', direction: 'down' },
  'comment toggle karo': { type: 'toggleComment' },
  'yeh line comment karo': { type: 'toggleComment' },
  'is line ko comment karo': { type: 'toggleComment' },
  'line comment karo': { type: 'toggleComment' },
  'indent karo': { type: 'indentLines', direction: 'indent' },
  'line indent karo': { type: 'indentLines', direction: 'indent' },
  'indent badhao': { type: 'indentLines', direction: 'indent' },
  'outdent karo': { type: 'indentLines', direction: 'outdent' },
  'line outdent karo': { type: 'indentLines', direction: 'outdent' },
  'indent ghatao': { type: 'indentLines', direction: 'outdent' },
  // Tabs / editor windows (parameterized switch/close are regexes)
  'khuli files dikhao': { type: 'listOpenTabs' },
  'kaun si files khuli hain': { type: 'listOpenTabs' },
  'kitne tab khule hain': { type: 'listOpenTabs' },
  'tab dikhao': { type: 'listOpenTabs' },
  'tab ki soochi': { type: 'listOpenTabs' },
  'khule tab dikhao': { type: 'listOpenTabs' },
  'agla tab': { type: 'nextTab' },
  'pichla tab': { type: 'prevTab' },
  'tab band karo': { type: 'closeTab' },
  'yeh tab band karo': { type: 'closeTab' },
  'haan tab band karo': { type: 'confirmCloseTab' },
  'bina saheje band karo': { type: 'confirmCloseTab' },
  'tab band mat karo': { type: 'cancelCloseTab' },
  'tab rehne do': { type: 'cancelCloseTab' },
  'editor baanto': { type: 'splitEditor', direction: 'right' },
  'editor daayein baanto': { type: 'splitEditor', direction: 'right' },
  'editor neeche baanto': { type: 'splitEditor', direction: 'down' },
  'screen baanto': { type: 'splitEditor', direction: 'right' },
  'dusre editor par jao': { type: 'focusOtherGroup' },
  'dusri window par jao': { type: 'focusOtherGroup' },
  'dusre group par jao': { type: 'focusOtherGroup' },
  // AI selection explain / fix preview (confirm applies, cancel drops)
  'selection samjhao': { type: 'explainSelection' },
  'chuna hua code samjhao': { type: 'explainSelection' },
  'selected code samjhao': { type: 'explainSelection' },
  'selection aasan karo': { type: 'simplifySelection' },
  'chuna hua code aasan karo': { type: 'simplifySelection' },
  'code saral karo': { type: 'simplifySelection' },
  'selected code simplify karo': { type: 'simplifySelection' },
  'error handling jodo': { type: 'addErrorHandling' },
  'isme error handling jodo': { type: 'addErrorHandling' },
  'test preview dikhao': { type: 'generateTestsPreview' },
  'is function ke test pehle dikhao': { type: 'generateTestsPreview' },
  'preview pakka karo': { type: 'confirmAiPreview' },
  'haan preview lagao': { type: 'confirmAiPreview' },
  'preview radd karo': { type: 'cancelAiPreview' },
  'preview mat lagao': { type: 'cancelAiPreview' },
  // Bookmarks + clipboard
  'bookmark lagao': { type: 'addBookmark' },
  'yahan bookmark lagao': { type: 'addBookmark' },
  'is line par bookmark lagao': { type: 'addBookmark' },
  'bookmark dikhao': { type: 'listBookmarks' },
  // Symbol navigation
  'functions ki soochi': { type: 'listFunctions' },
  'classes ki soochi': { type: 'listClasses' },
  'agla function': { type: 'nextFunction' },
  'pichla function': { type: 'prevFunction' },
  'agli class': { type: 'nextClass' },
  'pichli class': { type: 'prevClass' },
  'file ki rooprekha': { type: 'fileOutline' },
  'outline sunao': { type: 'fileOutline' },
  'bookmarks ki soochi': { type: 'listBookmarks' },
  'mere bookmarks': { type: 'listBookmarks' },
  'bookmark hatao': { type: 'deleteBookmark' },
  'yeh bookmark hatao': { type: 'deleteBookmark' },
  'yeh line copy karo': { type: 'copyLine' },
  'line copy karo': { type: 'copyLine' },
  'is line ko copy karo': { type: 'copyLine' },
  'chayan copy karo': { type: 'copySelection' },
  'chune hue ko copy karo': { type: 'copySelection' },
  'ise copy karo': { type: 'copySelection' },
  'clipboard padho': { type: 'readClipboard' },
  'clipboard mein kya hai': { type: 'readClipboard' },
  'clipboard chipkao': { type: 'pasteClipboard' },
  'paste karo': { type: 'pasteClipboard' },
  'yahan chipkao': { type: 'pasteClipboard' },
  'yahan paste karo': { type: 'pasteClipboard' },
  'haan paste karo': { type: 'confirmPaste' },
  'paste mat karo': { type: 'cancelPaste' },
  'paste radd karo': { type: 'cancelPaste' },
  // Voice notes / journal (parameterized forms are regexes below)
  'note jodo': { type: 'addNote' },
  'note likho': { type: 'addNote' },
  'mere notes': { type: 'listNotes' },
  'notes dikhao': { type: 'listNotes' },
  'notes ki soochi': { type: 'listNotes' },
  'journal dikhao': { type: 'listNotes' },
  'is file ke notes': { type: 'listNotes', scope: 'file' },
  'is line ke notes': { type: 'listNotes', scope: 'line' },
  'note padho': { type: 'readNote', latest: true },
  'aakhri note padho': { type: 'readNote', latest: true },
  'is line ka note padho': { type: 'readNote', thisLine: true },
  'aakhri note hatao': { type: 'deleteNote', latest: true },
  'is line ka note hatao': { type: 'deleteNote', thisLine: true },
  // Workspace summary (spoken back in Hindi)
  'project ka summary': { type: 'workspaceSummary', language: 'hi' },
  'project summary sunao': { type: 'workspaceSummary', language: 'hi' },
  'project ka summary sunao': { type: 'workspaceSummary', language: 'hi' },
  'project summary batao': { type: 'workspaceSummary', language: 'hi' },
  'workspace ka summary': { type: 'workspaceSummary', language: 'hi' },
  'workspace summary sunao': { type: 'workspaceSummary', language: 'hi' },
  'workspace ka summary sunao': { type: 'workspaceSummary', language: 'hi' },
  'project ke baare mein batao': { type: 'workspaceSummary', language: 'hi' },
  'is project ke baare mein batao': { type: 'workspaceSummary', language: 'hi' },
  'project ki jaankari do': { type: 'workspaceSummary', language: 'hi' },
  // File explorer (parameterized forms are regexes below)
  'files dikhao': { type: 'listFiles' },
  'filein dikhao': { type: 'listFiles' },
  'folders dikhao': { type: 'listFolders' },
  'haal ki files': { type: 'recentFiles' },
  'haal ki files dikhao': { type: 'recentFiles' },
  'recent files dikhao': { type: 'recentFiles' },
  'pichhli file kholo': { type: 'openRecentFile' },
  'file hatao': { type: 'deleteFile' },
  'yeh file hatao': { type: 'deleteFile' },
  'haan hatao': { type: 'confirmFileOperation' },
  'haan banao': { type: 'confirmFileOperation' },
  'mat hatao': { type: 'cancelFileOperation' },
  // Voice search (parameterized forms are regexes below)
  'agla match': { type: 'nextMatch' },
  'agla milan': { type: 'nextMatch' },
  'pichla match': { type: 'prevMatch' },
  'pichhla match': { type: 'prevMatch' },
  'pehla match': { type: 'firstMatch' },
  'aakhiri match': { type: 'lastMatch' },
  'kitne match hain': { type: 'countMatches' },
  'match gino': { type: 'countMatches' },
  'haan badal do': { type: 'confirmReplace' },
  'badal do': { type: 'confirmReplace' },
  'replace pakka karo': { type: 'confirmReplace' },
  'mat badlo': { type: 'cancelReplace' },
  'badlav radd karo': { type: 'cancelReplace' },
  'replace radd karo': { type: 'cancelReplace' },
  // Refactor: format / organize imports / quick fixes / rename answer.
  'format karo': { type: 'formatDocument' },
  'file format karo': { type: 'formatDocument' },
  'code format karo': { type: 'formatDocument' },
  'selection format karo': { type: 'formatSelection' },
  'chuna hua format karo': { type: 'formatSelection' },
  'import theek karo': { type: 'organizeImports' },
  'imports theek karo': { type: 'organizeImports' },
  'import sajao': { type: 'organizeImports' },
  'unused imports hatao': { type: 'organizeImports' },
  'quick fix batao': { type: 'listQuickFixes' },
  'quick fixes batao': { type: 'listQuickFixes' },
  'quick fix ki soochi': { type: 'listQuickFixes' },
  'haan naam badlo': { type: 'confirmRename' },
  'naam badal do': { type: 'confirmRename' },
  'naam mat badlo': { type: 'cancelRename' },
  'naam badalna radd karo': { type: 'cancelRename' },
  'haan fix lagao': { type: 'confirmQuickFix' },
  'fix lagao': { type: 'confirmQuickFix' },
  'quick fix pakka karo': { type: 'confirmQuickFix' },
  'fix mat lagao': { type: 'cancelQuickFix' },
  'quick fix radd karo': { type: 'cancelQuickFix' },
  // Guided tutorial: start/resume, step, practice, progress, restart.
  'tutorial shuru karo': { type: 'startTutorial' },
  'tutorial chalu karo': { type: 'startTutorial' },
  'tutorial jaari rakho': { type: 'startTutorial' },
  'agla lesson': { type: 'nextTutorialLesson' },
  'agla paath': { type: 'nextTutorialLesson' },
  'pichla lesson': { type: 'previousTutorialLesson' },
  'pichhla lesson': { type: 'previousTutorialLesson' },
  'lesson dohrao': { type: 'repeatTutorialLesson' },
  'practice batao': { type: 'tutorialPractice' },
  'tutorial ki pragati': { type: 'tutorialProgress' },
  'tutorial phir se shuru karo': { type: 'restartTutorial' },
  'tutorial dobara shuru karo': { type: 'restartTutorial' },
  // Snippets: list, and insert function/class/if/for/try by voice.
  'snippets ki suchi': { type: 'listSnippets' },
  'snippet ki suchi': { type: 'listSnippets' },
  'snippet batao': { type: 'listSnippets' },
  'snippets batao': { type: 'listSnippets' },
  'kaun se snippets hain': { type: 'listSnippets' },
  'function dalo': { type: 'insertSnippet', kind: 'function' },
  'function daalo': { type: 'insertSnippet', kind: 'function' },
  'ek function dalo': { type: 'insertSnippet', kind: 'function' },
  'function lagao': { type: 'insertSnippet', kind: 'function' },
  'class dalo': { type: 'insertSnippet', kind: 'class' },
  'ek class dalo': { type: 'insertSnippet', kind: 'class' },
  'class lagao': { type: 'insertSnippet', kind: 'class' },
  'if dalo': { type: 'insertSnippet', kind: 'if' },
  'ek if dalo': { type: 'insertSnippet', kind: 'if' },
  'if statement dalo': { type: 'insertSnippet', kind: 'if' },
  'shart dalo': { type: 'insertSnippet', kind: 'if' },
  'if else dalo': { type: 'insertSnippet', kind: 'ifElse' },
  'if else statement dalo': { type: 'insertSnippet', kind: 'ifElse' },
  'for loop dalo': { type: 'insertSnippet', kind: 'forLoop' },
  'ek for loop dalo': { type: 'insertSnippet', kind: 'forLoop' },
  'loop dalo': { type: 'insertSnippet', kind: 'forLoop' },
  'try dalo': { type: 'insertSnippet', kind: 'tryCatch' },
  'try catch dalo': { type: 'insertSnippet', kind: 'tryCatch' },
  'try except dalo': { type: 'insertSnippet', kind: 'tryCatch' },
  'try block dalo': { type: 'insertSnippet', kind: 'tryCatch' },
  'react component dalo': { type: 'insertSnippet', kind: 'reactComponent' },
  // Session recap / undo / redo / repeat
  'maine kya kiya': { type: 'sessionRecap' },
  'aaj maine kya kiya': { type: 'sessionRecap' },
  'undo history batao': { type: 'undoHistory' },
  'undo karo': { type: 'undoEdit' },
  'wapas lo': { type: 'undoEdit' },
  'redo karo': { type: 'redoEdit' },
  'wapas lao': { type: 'redoEdit' },
  'phir se bolo': { type: 'repeatAnnouncement' },
  'dobara bolo': { type: 'repeatAnnouncement' },
  'kya kaha': { type: 'repeatAnnouncement' },
};

/**
  * Transliterated (Roman-script / Hinglish) command phrases — the same
  * intents as HINDI_COMMANDS, for speakers whose STT returns Hindi in
  * Latin letters ("save karo", "file kholo", "agli galti"). Spelling
  * varies by speaker, so the most common single spelling is listed per
  * phrase; the table-driven test in parser.test.ts asserts every entry
  * here (and in HINDI_COMMANDS) routes to its intent, so the two maps
  * cannot drift apart silently. Parameterized commands (open by name,
  * go to a line, dictate, commit, checkout, …) are regexes in
  * parseVoiceCommand below, not entries here.
  */
export const HINGLISH_COMMANDS: Record<string, Intent> = {
  // Save / run / stop / close
  sahejo: { type: 'save' },
  'sahej lo': { type: 'save' },
  'save karo': { type: 'save' },
  'save kar do': { type: 'save' },
  'file sahejo': { type: 'save' },
  'file ko sahejo': { type: 'save' },
  'ise sahejo': { type: 'save' },
  chalao: { type: 'run' },
  'run karo': { type: 'run' },
  'run kar do': { type: 'run' },
  'ise chalao': { type: 'run' },
  'ise run karo': { type: 'run' },
  'code chalao': { type: 'run' },
  'program chalao': { type: 'run' },
  'test chalao': { type: 'runTests' },
  'test karo': { type: 'runTests' },
  'tests chalao': { type: 'runTests' },
  'test banao': { type: 'generateTests' },
  'is function ke liye test banao': { type: 'generateTests' },
  'build karo': { type: 'build' },
  'project build karo': { type: 'build' },
  ruko: { type: 'stopListening' },
  'ruk jao': { type: 'stopListening' },
  rukiye: { type: 'stopListening' },
  'ab ruko': { type: 'stopListening' },
  'bas karo': { type: 'stopListening' },
  'sunna band karo': { type: 'stopListening' },
  'sunna rok do': { type: 'stopListening' },
  'sunna band': { type: 'stopListening' },
  'bolna band karo': { type: 'stopSpeaking' },
  'bolna rok do': { type: 'stopSpeaking' },
  'padhna band karo': { type: 'stopSpeaking' },
  'chup karo': { type: 'stopSpeaking' },
  'chup raho': { type: 'stopSpeaking' },
  'chup ho jao': { type: 'stopSpeaking' },
  'band karo': { type: 'closeEditor' },
  'file band karo': { type: 'closeEditor' },
  'file ko band karo': { type: 'closeEditor' },
  'editor band karo': { type: 'closeEditor' },
  'ise band karo': { type: 'closeEditor' },
  // Reading
  'line padho': { type: 'readLine' },
  'yeh line padho': { type: 'readLine' },
  'is line ko padho': { type: 'readLine' },
  'vartamaan line padho': { type: 'readLine' },
  'yeh line kya hai': { type: 'readLine' },
  'chayan padho': { type: 'readSelection' },
  'chune hue ko padho': { type: 'readSelection' },
  'yeh padho': { type: 'readSelection' },
  'ise padho': { type: 'readSelection' },
  // Where am I / spell-check / selection
  'main kahan hoon': { type: 'whereAmI' },
  'main kahaan hoon': { type: 'whereAmI' },
  'main kis function mein hoon': { type: 'whereAmI' },
  'main kis file mein hoon': { type: 'whereAmI' },
  'is shabd ki vartani batao': { type: 'spellWord' },
  'yeh shabd kaise likha hai': { type: 'spellWord' },
  'shabd ki vartani': { type: 'spellWord' },
  'akshar akshar padho': { type: 'readCharacters' },
  'ek ek akshar padho': { type: 'readCharacters' },
  'kya chuna hai': { type: 'whatIsSelected' },
  'chayan kya hai': { type: 'whatIsSelected' },
  'file padho': { type: 'readFile' },
  'poori file padho': { type: 'readFile' },
  'saari file padho': { type: 'readFile' },
  'aage padho': { type: 'continueReading' },
  'padhte raho': { type: 'continueReading' },
  'aur padho': { type: 'continueReading' },
  'padhna jaari rakho': { type: 'continueReading' },
  // Errors
  'galtiyan padho': { type: 'readProblems' },
  'galtiyaan padho': { type: 'readProblems' },
  'samasyaen padho': { type: 'readProblems' },
  'trutiyan padho': { type: 'readProblems' },
  'error padho': { type: 'readProblems' },
  'kya galat hai': { type: 'readProblems' },
  'kya galat hua': { type: 'readProblems' },
  'kya gadbad hai': { type: 'readProblems' },
  'agli galti': { type: 'nextError' },
  'agli samasya': { type: 'nextError' },
  'agli truti': { type: 'nextError' },
  'agla error': { type: 'nextError' },
  'pichhli galti': { type: 'prevError' },
  'pichhli samasya': { type: 'prevError' },
  'pichhli truti': { type: 'prevError' },
  'pichhla error': { type: 'prevError' },
  'galtiyon ki soochi': { type: 'listErrors', scope: 'file' },
  'is file ki galtiyan batao': { type: 'listErrors', scope: 'file' },
  'poore project ki galtiyan batao': { type: 'listErrors', scope: 'workspace' },
  'workspace ki galtiyan batao': { type: 'listErrors', scope: 'workspace' },
  'saari galtiyan batao': { type: 'listErrors', scope: 'workspace' },
  'pehli galti': { type: 'firstError' },
  'pehla error': { type: 'firstError' },
  'aakhiri galti': { type: 'lastError' },
  'aakhiri error': { type: 'lastError' },
  // Terminal
  'terminal padho': { type: 'readTerminal' },
  'terminal mein kya hua': { type: 'readTerminal' },
  'terminal kya bola': { type: 'readTerminal' },
  'poora terminal padho': { type: 'readTerminalAll' },
  'saara terminal padho': { type: 'readTerminalAll' },
  'terminal kholo': { type: 'showTerminal' },
  'terminal dikhao': { type: 'showTerminal' },
  'terminalon ki soochi': { type: 'listTerminals' },
  'kaun se terminal khule hain': { type: 'listTerminals' },
  'kitne terminal khule hain': { type: 'listTerminals' },
  'aakhiri terminal output padho': { type: 'readLastTerminalOutput' },
  'pichla output padho': { type: 'readLastTerminalOutput' },
  'aakhiri output kya tha': { type: 'readLastTerminalOutput' },
  'terminal band karo': { type: 'killTerminal' },
  'terminal kill karo': { type: 'killTerminal' },
  'haan chalao': { type: 'confirmTerminalCommand' },
  'mat chalao': { type: 'cancelTerminalCommand' },
  'haan band karo': { type: 'confirmKillTerminal' },
  'band mat karo': { type: 'cancelKillTerminal' },
  'sidebar dikhao': { type: 'toggleSidebar' },
  'sidebar chhipao': { type: 'toggleSidebar' },
  'file explorer dikhao': { type: 'toggleSidebar' },
  'panel dikhao': { type: 'togglePanel' },
  'panel chhipao': { type: 'togglePanel' },
  // Test results
  'test result padho': { type: 'readTestResults' },
  'test ka nateeja batao': { type: 'readTestResults' },
  'kaun se test fail hue': { type: 'readTestResults' },
  // Test runner: this file / rerun failed / summary history / confirm.
  // Parameterized forms (a named file or test) are regexes below.
  'is file mein test chalao': { type: 'runTestsInFile' },
  'is file ke test chalao': { type: 'runTestsInFile' },
  'fail hue test phir chalao': { type: 'rerunFailedTests' },
  'failed test phir chalao': { type: 'rerunFailedTests' },
  'test history batao': { type: 'testSummaryHistory' },
  'test ka itihaas batao': { type: 'testSummaryHistory' },
  'pichhle test result batao': { type: 'testSummaryHistory' },
  'haan test chalao': { type: 'confirmTestCommand' },
  'test mat chalao': { type: 'cancelTestCommand' },
  // Git
  'git status': { type: 'gitStatus' },
  'kya badla hai': { type: 'gitStatus' },
  'badlav dikhao': { type: 'gitStatus' },
  'kis branch par hoon': { type: 'gitBranch' },
  'current branch kya hai': { type: 'gitBranch' },
  'push karo': { type: 'gitPush' },
  'git push karo': { type: 'gitPush' },
  'git status vistaar se': { type: 'gitStatusDetailed' },
  'vistaarit git status': { type: 'gitStatusDetailed' },
  'badlav vistaar se batao': { type: 'gitStatusDetailed' },
  'diff ka saaraansh': { type: 'gitDiffSummary' },
  'diff ka saransh': { type: 'gitDiffSummary' },
  'kitni linein badleen': { type: 'gitDiffSummary' },
  'branch ki soochi': { type: 'gitListBranches' },
  'branches dikhao': { type: 'gitListBranches' },
  'saari branch dikhao': { type: 'gitListBranches' },
  'stash ki soochi': { type: 'gitStashList' },
  'stash dikhao': { type: 'gitStashList' },
  'kya stash hai': { type: 'gitStashList' },
  'pichhle commit dikhao': { type: 'gitLastCommits' },
  'aakhiri commit dikhao': { type: 'gitLastCommits' },
  // Diff review
  'badlav dekho': { type: 'reviewDiff' },
  'diff dekho': { type: 'reviewDiff' },
  'agla badlav': { type: 'nextDiffHunk' },
  'agla hunk': { type: 'nextDiffHunk' },
  'pichhla badlav': { type: 'prevDiffHunk' },
  'pichhla hunk': { type: 'prevDiffHunk' },
  'is badlav ko rakho': { type: 'approveDiffHunk' },
  'badlav manzoor karo': { type: 'approveDiffHunk' },
  'yeh badlav hatao': { type: 'undoDiffHunk' },
  'badlav wapas lo': { type: 'undoDiffHunk' },
  // Debugging
  'breakpoint lagao': { type: 'setBreakpoint' },
  'breakpoint yahan lagao': { type: 'setBreakpoint' },
  'breakpoint hatao': { type: 'removeBreakpoint' },
  'breakpoint dikhao': { type: 'listBreakpoints' },
  'breakpoints ki soochi': { type: 'listBreakpoints' },
  'debug karo': { type: 'startDebugging' },
  'debugging shuru karo': { type: 'startDebugging' },
  debug: { type: 'startDebugging' },
  'debugging band karo': { type: 'stopDebugging' },
  'debugging roko': { type: 'stopDebugging' },
  'step over': { type: 'debugStep', step: 'over' },
  'step in': { type: 'debugStep', step: 'into' },
  'step out': { type: 'debugStep', step: 'out' },
  'jaari rakho': { type: 'debugContinue' },
  'debugging jaari rakho': { type: 'debugContinue' },
  'breakpoint toggle karo': { type: 'toggleBreakpoint' },
  'breakpoint chalu karo': { type: 'enableBreakpoint' },
  'breakpoint band karo': { type: 'disableBreakpoint' },
  'saare breakpoint hatao': { type: 'removeAllBreakpoints' },
  'sabhi breakpoint hatao': { type: 'removeAllBreakpoints' },
  'debugging pause karo': { type: 'debugPause' },
  'program roko': { type: 'debugPause' },
  'debugging phir se shuru karo': { type: 'debugRestart' },
  'call stack dikhao': { type: 'debugCallStack' },
  'call stack sunao': { type: 'debugCallStack' },
  'main kahan ruka hoon': { type: 'debugCallStack' },
  'variable dikhao': { type: 'debugVariables' },
  'variables ki soochi': { type: 'debugVariables' },
  'variable sunao': { type: 'debugVariables' },
  'watch list dikhao': { type: 'listWatch' },
  'watch list sunao': { type: 'listWatch' },
  'watch list saaf karo': { type: 'clearWatch' },
  'function ke andar jao': { type: 'debugStep', step: 'into' },
  'function se bahar aao': { type: 'debugStep', step: 'out' },
  // Understand: outline, explain, usages, errors
  'is file mein kya hai': { type: 'fileOutline' },
  'functions ki soochi': { type: 'listFunctions' },
  'classes ki soochi': { type: 'listClasses' },
  'agla function': { type: 'nextFunction' },
  'pichla function': { type: 'prevFunction' },
  'pichhla function': { type: 'prevFunction' },
  'agli class': { type: 'nextClass' },
  'pichli class': { type: 'prevClass' },
  'pichhli class': { type: 'prevClass' },
  'file ki rooprekha': { type: 'fileOutline' },
  'is file ka outline': { type: 'fileOutline' },
  'outline sunao': { type: 'fileOutline' },
  'yeh function kya karta hai': { type: 'explainFunction' },
  'yeh kya karta hai': { type: 'explainFunction' },
  'yeh kahan istemal hota hai': { type: 'findUsages' },
  'yeh kahan upyog hota hai': { type: 'findUsages' },
  'is error ka kya matlab hai': { type: 'explainError' },
  'is galti ka kya matlab hai': { type: 'explainError' },
  'vartaman galti samjhao': { type: 'explainError' },
  'yeh galti samjhao': { type: 'explainError' },
  'ai se is error ko samjhao': { type: 'askMuseAboutError' },
  'ai se yeh galti samjhao': { type: 'askMuseAboutError' },
  // Translation / voice clone / Muse
  'anuvaad shuru karo': { type: 'startTranslation' },
  'anuvaad band karo': { type: 'stopTranslation' },
  'meri awaaz clone karo': { type: 'cloneVoice' },
  'awaaz clone karo': { type: 'cloneVoice' },
  'muse se samjhao': { type: 'explainWithMuse' },
  'muse se is error ke baare mein puchho': { type: 'askMuseAboutError' },
  // Taught commands
  'mujhe command sikhao': { type: 'teachCommand' },
  'mere command kya hain': { type: 'listMacros' },
  // Display / accessibility
  'high contrast chalu karo': { type: 'highContrastOn' },
  'high contrast band karo': { type: 'highContrastOff' },
  'text bada karo': { type: 'fontSizeBigger' },
  'text chhota karo': { type: 'fontSizeSmaller' },
  'word wrap chalu karo': { type: 'wordWrapOn' },
  'word wrap band karo': { type: 'wordWrapOff' },
  'screen reader chalu karo': { type: 'screenReaderOn' },
  'screen reader band karo': { type: 'screenReaderOff' },
  // Settings by voice
  'meri settings padho': { type: 'readSettings' },
  'settings padho': { type: 'readSettings' },
  'settings kya hain': { type: 'readSettings' },
  'meri settings kya hain': { type: 'readSettings' },
  'kam bolo': { type: 'setVerbosity', verbosity: 'brief' },
  'chhota bolo': { type: 'setVerbosity', verbosity: 'brief' },
  'normal bolo': { type: 'setVerbosity', verbosity: 'normal' },
  'tez bolo': { type: 'speechRateFaster' },
  'dheere bolo': { type: 'speechRateSlower' },
  'dark theme karo': { type: 'setTheme', theme: 'dark' },
  'light theme karo': { type: 'setTheme', theme: 'light' },
  'bhasha hindi karo': { type: 'setLanguage', language: 'hi' },
  'hindi mein bolo': { type: 'setLanguage', language: 'hi' },
  'bhasha english karo': { type: 'setLanguage', language: 'en' },
  'english mein bolo': { type: 'setLanguage', language: 'en' },
  'braille ke liye padho': { type: 'readForBraille' },
  'braille dikhao': { type: 'showBraille' },
  'braille aage': { type: 'braillePanForward' },
  'braille peechhe': { type: 'braillePanBack' },
  // Packages by voice (parameterized install is a regex below)
  'dependencies dikhao': { type: 'listDependencies', kind: 'all' },
  'package dikhao': { type: 'listDependencies', kind: 'all' },
  'dev dependencies dikhao': { type: 'listDependencies', kind: 'devDependencies' },
  'scripts dikhao': { type: 'listPackageScripts' },
  'package scripts dikhao': { type: 'listPackageScripts' },
  'purane packages check karo': { type: 'checkOutdatedPackages' },
  'kaun se packages purane hain': { type: 'checkOutdatedPackages' },
  'package updates check karo': { type: 'checkOutdatedPackages' },
  'haan install karo': { type: 'confirmInstallPackage' },
  'install pakka karo': { type: 'confirmInstallPackage' },
  'install mat karo': { type: 'cancelInstallPackage' },
  'install radd karo': { type: 'cancelInstallPackage' },
  // Tasks and scripts by voice (named forms are regexes below)
  'task dikhao': { type: 'listTasks' },
  'tasks dikhao': { type: 'listTasks' },
  'task ki soochi': { type: 'listTasks' },
  'kaun se task hain': { type: 'listTasks' },
  'task aur scripts dikhao': { type: 'listTasks' },
  'tasks aur scripts dikhao': { type: 'listTasks' },
  'task band karo': { type: 'stopTask' },
  'task rok do': { type: 'stopTask' },
  'chalta task band karo': { type: 'stopTask' },
  'build band karo': { type: 'stopTask', name: 'build' },
  'build rok do': { type: 'stopTask', name: 'build' },
  'haan task chalao': { type: 'confirmRunTask' },
  'task mat chalao': { type: 'cancelRunTask' },
  // Comments / TODOs / docstrings (parameterized forms are regexes)
  'todo soochi': { type: 'listTodos', scope: 'file' },
  'todo ki soochi': { type: 'listTodos', scope: 'file' },
  'mere todo padho': { type: 'listTodos', scope: 'file' },
  'todo padho': { type: 'listTodos', scope: 'file' },
  'is file ke todo padho': { type: 'listTodos', scope: 'file' },
  'poore project ke todo padho': { type: 'listTodos', scope: 'workspace' },
  'workspace ke todo padho': { type: 'listTodos', scope: 'workspace' },
  'todo jodo': { type: 'addTodo' },
  'docstring jodo': { type: 'addDocstring' },
  'is function ke liye docstring jodo': { type: 'addDocstring' },
  'function ka docstring banao': { type: 'addDocstring' },
  // Selection / line editing (delete only proposes; yes confirms)
  'yeh line chuno': { type: 'selectThisLine' },
  'is line ko chuno': { type: 'selectThisLine' },
  'vartamaan line chuno': { type: 'selectThisLine' },
  'yeh function chuno': { type: 'selectThisFunction' },
  'is function ko chuno': { type: 'selectThisFunction' },
  'function chuno': { type: 'selectThisFunction' },
  'yeh block chuno': { type: 'selectThisBlock' },
  'is block ko chuno': { type: 'selectThisBlock' },
  'block chuno': { type: 'selectThisBlock' },
  'yeh line hatao': { type: 'deleteLine' },
  'is line ko hatao': { type: 'deleteLine' },
  'line hatao': { type: 'deleteLine' },
  'chuni hui lines hatao': { type: 'deleteLine' },
  'haan line hatao': { type: 'confirmDeleteLine' },
  'line hatana pakka karo': { type: 'confirmDeleteLine' },
  'line mat hatao': { type: 'cancelDeleteLine' },
  'line hatana radd karo': { type: 'cancelDeleteLine' },
  'yeh line dohrao': { type: 'duplicateLine' },
  'is line ko dohrao': { type: 'duplicateLine' },
  'line dohrao': { type: 'duplicateLine' },
  'yeh line duplicate karo': { type: 'duplicateLine' },
  'line duplicate karo': { type: 'duplicateLine' },
  'line upar le jao': { type: 'moveLine', direction: 'up' },
  'yeh line upar le jao': { type: 'moveLine', direction: 'up' },
  'line upar khiskao': { type: 'moveLine', direction: 'up' },
  'line neeche le jao': { type: 'moveLine', direction: 'down' },
  'yeh line neeche le jao': { type: 'moveLine', direction: 'down' },
  'line neeche khiskao': { type: 'moveLine', direction: 'down' },
  'comment toggle karo': { type: 'toggleComment' },
  'yeh line comment karo': { type: 'toggleComment' },
  'is line ko comment karo': { type: 'toggleComment' },
  'line comment karo': { type: 'toggleComment' },
  'indent karo': { type: 'indentLines', direction: 'indent' },
  'line indent karo': { type: 'indentLines', direction: 'indent' },
  'indent badhao': { type: 'indentLines', direction: 'indent' },
  'outdent karo': { type: 'indentLines', direction: 'outdent' },
  'line outdent karo': { type: 'indentLines', direction: 'outdent' },
  'indent ghatao': { type: 'indentLines', direction: 'outdent' },
  // Tabs / editor windows (parameterized switch/close are regexes)
  'khuli files dikhao': { type: 'listOpenTabs' },
  'kaun si files khuli hain': { type: 'listOpenTabs' },
  'kitne tab khule hain': { type: 'listOpenTabs' },
  'tab dikhao': { type: 'listOpenTabs' },
  'tab ki soochi': { type: 'listOpenTabs' },
  'khule tab dikhao': { type: 'listOpenTabs' },
  'agla tab': { type: 'nextTab' },
  'pichla tab': { type: 'prevTab' },
  'tab band karo': { type: 'closeTab' },
  'yeh tab band karo': { type: 'closeTab' },
  'haan tab band karo': { type: 'confirmCloseTab' },
  'bina saheje band karo': { type: 'confirmCloseTab' },
  'tab band mat karo': { type: 'cancelCloseTab' },
  'tab rehne do': { type: 'cancelCloseTab' },
  'editor baanto': { type: 'splitEditor', direction: 'right' },
  'editor daayein baanto': { type: 'splitEditor', direction: 'right' },
  'editor neeche baanto': { type: 'splitEditor', direction: 'down' },
  'screen baanto': { type: 'splitEditor', direction: 'right' },
  'dusre editor par jao': { type: 'focusOtherGroup' },
  'dusri window par jao': { type: 'focusOtherGroup' },
  'dusre group par jao': { type: 'focusOtherGroup' },
  // AI selection explain / fix preview (confirm applies, cancel drops)
  'selection samjhao': { type: 'explainSelection' },
  'chuna hua code samjhao': { type: 'explainSelection' },
  'selected code samjhao': { type: 'explainSelection' },
  'selection aasan karo': { type: 'simplifySelection' },
  'chuna hua code aasan karo': { type: 'simplifySelection' },
  'code saral karo': { type: 'simplifySelection' },
  'selected code simplify karo': { type: 'simplifySelection' },
  'error handling jodo': { type: 'addErrorHandling' },
  'isme error handling jodo': { type: 'addErrorHandling' },
  'test preview dikhao': { type: 'generateTestsPreview' },
  'is function ke test pehle dikhao': { type: 'generateTestsPreview' },
  'preview pakka karo': { type: 'confirmAiPreview' },
  'haan preview lagao': { type: 'confirmAiPreview' },
  'preview radd karo': { type: 'cancelAiPreview' },
  'preview mat lagao': { type: 'cancelAiPreview' },
  // Bookmarks + clipboard
  'bookmark lagao': { type: 'addBookmark' },
  'yahan bookmark lagao': { type: 'addBookmark' },
  'is line par bookmark lagao': { type: 'addBookmark' },
  'bookmark dikhao': { type: 'listBookmarks' },
  'bookmarks ki soochi': { type: 'listBookmarks' },
  'mere bookmarks': { type: 'listBookmarks' },
  'bookmark hatao': { type: 'deleteBookmark' },
  'yeh bookmark hatao': { type: 'deleteBookmark' },
  'yeh line copy karo': { type: 'copyLine' },
  'line copy karo': { type: 'copyLine' },
  'is line ko copy karo': { type: 'copyLine' },
  'chayan copy karo': { type: 'copySelection' },
  'chune hue ko copy karo': { type: 'copySelection' },
  'ise copy karo': { type: 'copySelection' },
  'clipboard padho': { type: 'readClipboard' },
  'clipboard mein kya hai': { type: 'readClipboard' },
  'clipboard chipkao': { type: 'pasteClipboard' },
  'paste karo': { type: 'pasteClipboard' },
  'yahan chipkao': { type: 'pasteClipboard' },
  'yahan paste karo': { type: 'pasteClipboard' },
  'haan paste karo': { type: 'confirmPaste' },
  'paste mat karo': { type: 'cancelPaste' },
  'paste radd karo': { type: 'cancelPaste' },
  // Voice notes / journal (parameterized forms are regexes below)
  'note jodo': { type: 'addNote' },
  'note likho': { type: 'addNote' },
  'mere notes': { type: 'listNotes' },
  'notes dikhao': { type: 'listNotes' },
  'notes ki soochi': { type: 'listNotes' },
  'journal dikhao': { type: 'listNotes' },
  'is file ke notes': { type: 'listNotes', scope: 'file' },
  'is line ke notes': { type: 'listNotes', scope: 'line' },
  'note padho': { type: 'readNote', latest: true },
  'aakhri note padho': { type: 'readNote', latest: true },
  'is line ka note padho': { type: 'readNote', thisLine: true },
  'aakhri note hatao': { type: 'deleteNote', latest: true },
  'is line ka note hatao': { type: 'deleteNote', thisLine: true },
  // Workspace summary (spoken back in Hindi)
  'project ka summary': { type: 'workspaceSummary', language: 'hi' },
  'project summary sunao': { type: 'workspaceSummary', language: 'hi' },
  'project ka summary sunao': { type: 'workspaceSummary', language: 'hi' },
  'project summary batao': { type: 'workspaceSummary', language: 'hi' },
  'workspace ka summary': { type: 'workspaceSummary', language: 'hi' },
  'workspace summary sunao': { type: 'workspaceSummary', language: 'hi' },
  'workspace ka summary sunao': { type: 'workspaceSummary', language: 'hi' },
  'project ke baare mein batao': { type: 'workspaceSummary', language: 'hi' },
  'is project ke baare mein batao': { type: 'workspaceSummary', language: 'hi' },
  'project ki jaankari do': { type: 'workspaceSummary', language: 'hi' },
  // File explorer (parameterized forms are regexes below)
  'files dikhao': { type: 'listFiles' },
  'filein dikhao': { type: 'listFiles' },
  'files ki soochi': { type: 'listFiles' },
  'folders dikhao': { type: 'listFolders' },
  'folders ki soochi': { type: 'listFolders' },
  'haal ki files': { type: 'recentFiles' },
  'haal ki files dikhao': { type: 'recentFiles' },
  'recent files dikhao': { type: 'recentFiles' },
  'pichhli file kholo': { type: 'openRecentFile' },
  'file hatao': { type: 'deleteFile' },
  'yeh file hatao': { type: 'deleteFile' },
  'haan hatao': { type: 'confirmFileOperation' },
  'haan banao': { type: 'confirmFileOperation' },
  'mat hatao': { type: 'cancelFileOperation' },
  'file operation radd karo': { type: 'cancelFileOperation' },
  // Voice search (parameterized forms are regexes below)
  'agla match': { type: 'nextMatch' },
  'agla milan': { type: 'nextMatch' },
  'pichla match': { type: 'prevMatch' },
  'pichhla match': { type: 'prevMatch' },
  'pehla match': { type: 'firstMatch' },
  'aakhiri match': { type: 'lastMatch' },
  'kitne match hain': { type: 'countMatches' },
  'match gino': { type: 'countMatches' },
  'haan badal do': { type: 'confirmReplace' },
  'badal do': { type: 'confirmReplace' },
  'replace pakka karo': { type: 'confirmReplace' },
  'mat badlo': { type: 'cancelReplace' },
  'badlav radd karo': { type: 'cancelReplace' },
  'replace radd karo': { type: 'cancelReplace' },
  // Refactor: format / organize imports / quick fixes / rename answer.
  'format karo': { type: 'formatDocument' },
  'file format karo': { type: 'formatDocument' },
  'code format karo': { type: 'formatDocument' },
  'selection format karo': { type: 'formatSelection' },
  'chuna hua format karo': { type: 'formatSelection' },
  'import theek karo': { type: 'organizeImports' },
  'imports theek karo': { type: 'organizeImports' },
  'import sajao': { type: 'organizeImports' },
  'unused imports hatao': { type: 'organizeImports' },
  'quick fix batao': { type: 'listQuickFixes' },
  'quick fixes batao': { type: 'listQuickFixes' },
  'quick fix ki soochi': { type: 'listQuickFixes' },
  'haan naam badlo': { type: 'confirmRename' },
  'naam badal do': { type: 'confirmRename' },
  'naam mat badlo': { type: 'cancelRename' },
  'naam badalna radd karo': { type: 'cancelRename' },
  'haan fix lagao': { type: 'confirmQuickFix' },
  'fix lagao': { type: 'confirmQuickFix' },
  'quick fix pakka karo': { type: 'confirmQuickFix' },
  'fix mat lagao': { type: 'cancelQuickFix' },
  'quick fix radd karo': { type: 'cancelQuickFix' },
  // Guided tutorial: start/resume, step, practice, progress, restart.
  'tutorial shuru karo': { type: 'startTutorial' },
  'tutorial chalu karo': { type: 'startTutorial' },
  'tutorial jaari rakho': { type: 'startTutorial' },
  'guided tutorial shuru karo': { type: 'startTutorial' },
  'agla lesson': { type: 'nextTutorialLesson' },
  'agla paath': { type: 'nextTutorialLesson' },
  'pichla lesson': { type: 'previousTutorialLesson' },
  'pichhla lesson': { type: 'previousTutorialLesson' },
  'pichla paath': { type: 'previousTutorialLesson' },
  'lesson dohrao': { type: 'repeatTutorialLesson' },
  'paath dohrao': { type: 'repeatTutorialLesson' },
  'practice batao': { type: 'tutorialPractice' },
  'abhyaas batao': { type: 'tutorialPractice' },
  'tutorial ki pragati': { type: 'tutorialProgress' },
  'tutorial pragati': { type: 'tutorialProgress' },
  'tutorial phir se shuru karo': { type: 'restartTutorial' },
  'tutorial dobara shuru karo': { type: 'restartTutorial' },
  // Snippets: list, and insert function/class/if/for/try by voice.
  'snippets ki suchi': { type: 'listSnippets' },
  'snippet ki suchi': { type: 'listSnippets' },
  'snippet batao': { type: 'listSnippets' },
  'snippets batao': { type: 'listSnippets' },
  'kaun se snippets hain': { type: 'listSnippets' },
  'function dalo': { type: 'insertSnippet', kind: 'function' },
  'function daalo': { type: 'insertSnippet', kind: 'function' },
  'ek function dalo': { type: 'insertSnippet', kind: 'function' },
  'function lagao': { type: 'insertSnippet', kind: 'function' },
  'class dalo': { type: 'insertSnippet', kind: 'class' },
  'ek class dalo': { type: 'insertSnippet', kind: 'class' },
  'class lagao': { type: 'insertSnippet', kind: 'class' },
  'if dalo': { type: 'insertSnippet', kind: 'if' },
  'ek if dalo': { type: 'insertSnippet', kind: 'if' },
  'if statement dalo': { type: 'insertSnippet', kind: 'if' },
  'shart dalo': { type: 'insertSnippet', kind: 'if' },
  'if else dalo': { type: 'insertSnippet', kind: 'ifElse' },
  'if else statement dalo': { type: 'insertSnippet', kind: 'ifElse' },
  'for loop dalo': { type: 'insertSnippet', kind: 'forLoop' },
  'ek for loop dalo': { type: 'insertSnippet', kind: 'forLoop' },
  'loop dalo': { type: 'insertSnippet', kind: 'forLoop' },
  'try dalo': { type: 'insertSnippet', kind: 'tryCatch' },
  'try catch dalo': { type: 'insertSnippet', kind: 'tryCatch' },
  'try except dalo': { type: 'insertSnippet', kind: 'tryCatch' },
  'try block dalo': { type: 'insertSnippet', kind: 'tryCatch' },
  'react component dalo': { type: 'insertSnippet', kind: 'reactComponent' },
  // Session recap / undo / redo / repeat
  'maine kya kiya': { type: 'sessionRecap' },
  'maine kya kya kiya': { type: 'sessionRecap' },
  'aaj maine kya kiya': { type: 'sessionRecap' },
  'session recap batao': { type: 'sessionRecap' },
  'undo history': { type: 'undoHistory' },
  'undo history batao': { type: 'undoHistory' },
  'undo karo': { type: 'undoEdit' },
  'wapas lo': { type: 'undoEdit' },
  'ise wapas lo': { type: 'undoEdit' },
  'redo karo': { type: 'redoEdit' },
  'wapas lao': { type: 'redoEdit' },
  'phir se karo': { type: 'redoEdit' },
  'phir se bolo': { type: 'repeatAnnouncement' },
  'dobara bolo': { type: 'repeatAnnouncement' },
  'phir bolo': { type: 'repeatAnnouncement' },
  'kya kaha': { type: 'repeatAnnouncement' },
  'kya bola': { type: 'repeatAnnouncement' },
};

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
};

/** Devanagari digits (०-९) -> ASCII digits, for "लाइन ४२ पर जाओ". */
const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

/**
  * Hindi number words -> values. Covers 1-19, the tens, and every
  * compound 21-99 (e.g. बयालीस = 42, इक्यावन = 51, निन्यानवे = 99),
  * plus common spelling variants (पांच/पाँच, छह/छः). Compounds are
  * single words with their full value, so the same accumulation loop
  * as English works: "एक सौ तेईस" is 1, then सौ multiplies to 100,
  * then तेईस adds 23.
  */
const HINDI_NUMBERS: Record<string, number> = {
  शून्य: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, छः: 6,
  सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13,
  चौदह: 14, पंद्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19,
  बीस: 20, इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25,
  छब्बीस: 26, सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29, तीस: 30,
  इकतीस: 31, बत्तीस: 32, तैंतीस: 33, चौंतीस: 34, पैंतीस: 35,
  छत्तीस: 36, सैंतीस: 37, अड़तीस: 38, उनतालीस: 39, चालीस: 40,
  इकतालीस: 41, बयालीस: 42, तैंतालीस: 43, चौवालीस: 44, पैंतालीस: 45,
  छियालीस: 46, सैंतालीस: 47, अड़तालीस: 48, उनचास: 49, पचास: 50,
  इक्यावन: 51, बावन: 52, तिरेपन: 53, चौवन: 54, पचपन: 55,
  छप्पन: 56, सत्तावन: 57, अट्ठावन: 58, उनसठ: 59, साठ: 60,
  इकसठ: 61, बासठ: 62, तिरेसठ: 63, चौंसठ: 64, पैंसठ: 65,
  छियासठ: 66, सड़सठ: 67, अड़सठ: 68, उनहत्तर: 69, सत्तर: 70,
  इकहत्तर: 71, बहत्तर: 72, तिहत्तर: 73, चौहत्तर: 74, पचहत्तर: 75,
  छिहत्तर: 76, सतहत्तर: 77, अठहत्तर: 78, उनासी: 79, अस्सी: 80,
  इक्यासी: 81, बयासी: 82, तिरासी: 83, चौरासी: 84, पचासी: 85,
  छियासी: 86, सत्तासी: 87, अट्ठासी: 88, नवासी: 89, नब्बे: 90,
  इक्यानवे: 91, बानवे: 92, तिरानवे: 93, चौरानवे: 94, पचानवे: 95,
  छियानवे: 96, सत्तानवे: 97, अट्ठानवे: 98, निन्यानवे: 99,
};

/**
  * Transliterated (Roman-script) Hindi number words -> values. Same
  * coverage as HINDI_NUMBERS (1-19, the tens, every compound 21-99),
  * most common single spelling per number — Roman Hindi spelling
  * varies by speaker, so only the dominant spelling is listed.
  * parseNumber checks this table alongside HINDI_NUMBERS, so "line
  * bayalees par jao" jumps to 42 exactly like "लाइन बयालीस पर जाओ".
  *
  * Keys are stored vowel-normalized (long "aa" -> "a", long "ee" ->
  * "i") and parseNumber normalizes the input word the same way before
  * lookup, so the spellings a speaker or STT engine actually produces
  * — "bayaalees", "bayalees", "bayalis" — all land on 42. ("oo" is
  * deliberately NOT collapsed: "do" = 2 must stay "do", never "du".)
  */
const HINGLISH_NUMBERS: Record<string, number> = {
  shunya: 0, ek: 1, do: 2, tin: 3, char: 4, panch: 5, chhah: 6, chhi: 6, chheh: 6, // chheh: single-e spelling of 6
  sat: 7, ath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, terah: 13,
  chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19,
  bis: 20, ikkis: 21, bais: 22, tais: 23, ties: 23, chaubis: 24, pachchis: 25,
  chhabbis: 26, satais: 27, athais: 28, sattais: 27, atthais: 28, untis: 29, tis: 30,
  iktis: 31, battis: 32, taintis: 33, chauntis: 34, paintis: 35,
  chhattis: 36, saintis: 37, adtis: 38, untalis: 39, chalis: 40,
  iktalis: 41, bayalis: 42, taintalis: 43, chauvalis: 44, paintalis: 45,
  chhiyalis: 46, saintalis: 47, adtalis: 48, unchas: 49, pachas: 50,
  ikyavan: 51, bavan: 52, tirepan: 53, chauvan: 54, pachpan: 55,
  chhappan: 56, sattavan: 57, athavan: 58, atthavan: 58, unsath: 59, sath: 60,
  iksath: 61, basath: 62, tiresath: 63, chaunsath: 64, painsath: 65,
  chhiyasath: 66, sadsath: 67, adsath: 68, unhattar: 69, satar: 70, sattar: 70,
  ikhattar: 71, bahattar: 72, tihattar: 73, chauhattar: 74, pachhattar: 75,
  chhihattar: 76, satahattar: 77, athhattar: 78, unasi: 79, asi: 80,
  ikyasi: 81, bayasi: 82, tirasi: 83, chaurasi: 84, pachasi: 85,
  chhiyasi: 86, sattasi: 87, athasi: 88, atthasi: 88, navasi: 89, nabbe: 90,
  ikyanve: 91, banve: 92, tiranve: 93, chauranve: 94, pachanve: 95,
  chhiyanve: 96, sattanve: 97, athanve: 98, atthanve: 98, ninyanve: 99,
};

/** Collapse Roman Hindi long vowels the way HINGLISH_NUMBERS is keyed. */
function normalizeRomanHindiWord(word: string): string {
  return word.replace(/aa/g, 'a').replace(/ee/g, 'i');
}
/**
  * Parse a number written as digits ("42", "४२") or words ("forty two",
  * "one hundred and twenty three", "two thousand and five", "बयालीस",
  * "एक सौ तेईस", "bayalees", "ek sau taees"). Returns undefined when
  * the text is not a number.
  */
export function parseNumber(text: string): number | undefined {
  const trimmed = text
    .trim()
    .toLowerCase()
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d]);
  if (/^\d+$/.test(trimmed)) {
    return parseInt(trimmed, 10);
  }
  const words = trimmed.split(/[\s-]+/).filter(Boolean);
  if (words.length === 0) {
    return undefined;
  }
  // Grammar-checked accumulation. The old loop added every recognised
  // word, so a duplicated STT word silently became a different number
  // ("twenty twenty" -> 40, "five five" -> 10, "hundred hundred" ->
  // 10000) and the editor jumped to the wrong line without a word.
  // Now each word must fit the number grammar: one small/tens part per
  // hundreds group, one "hundred" per group, one "thousand" overall,
  // "and" only after hundred/thousand, and zero only on its own.
  let result = 0;
  let current = 0; // value of the current (<1000) group
  let groupHasHundred = false;
  let tensSeen = false;
  let smallSeen = false; // a 1-99 part already added to this group
  let thousandSeen = false;
  let seen = false;
  let prevWasAnd = false;
  let prevWasScale = false; // previous word was hundred/thousand
  for (const word of words) {
    if (word === 'and') {
      if (!prevWasScale || prevWasAnd) {
        return undefined;
      }
      prevWasAnd = true;
      continue;
    }
    const isHundred =
      word === 'hundred' || word === 'सौ' || word === 'sau' || word === 'so';
    const isThousand =
      word === 'thousand' ||
      word === 'हजार' ||
      word === 'हज़ार' ||
      word === 'hazaar' ||
      word === 'hazar';
    if (isHundred) {
      // Bare "hundred"/"sau" is 100; "twenty hundred" stays 2000.
      if (groupHasHundred || current > 99) {
        return undefined;
      }
      current = (current || 1) * 100;
      groupHasHundred = true;
      tensSeen = false;
      smallSeen = false;
    } else if (isThousand) {
      if (thousandSeen) {
        return undefined;
      }
      result += (current || 1) * 1000;
      current = 0;
      groupHasHundred = false;
      tensSeen = false;
      smallSeen = false;
      thousandSeen = true;
    } else if (ownValue(TENS, word) !== undefined) {
      if (tensSeen || smallSeen) {
        return undefined;
      }
      current += ownValue(TENS, word) as number;
      tensSeen = true;
    } else {
      const value =
        ownValue(ONES, word) ??
        ownValue(HINDI_NUMBERS, word) ??
        ownValue(HINGLISH_NUMBERS, normalizeRomanHindiWord(word));
      if (value === undefined) {
        return undefined;
      }
      if (value === 0) {
        // Zero is only a number on its own ("zero hundred" is not 100).
        if (seen || words.length > 1) {
          return undefined;
        }
        return 0;
      }
      // After a tens word only a 1-9 ones word may follow ("twenty
      // one", not "twenty eleven"); a Hindi compound (21-99, one word)
      // or an English teen needs an empty small part.
      if (smallSeen || (tensSeen && value > 9)) {
        return undefined;
      }
      current += value;
      smallSeen = true;
    }
    seen = true;
    prevWasAnd = false;
    prevWasScale = isHundred || isThousand;
  }
  if (!seen || prevWasAnd) {
    return undefined;
  }
  return result + current;
}

/**
  * Render one side of a spoken breakpoint condition as a debug-adapter
  * expression: number words become digits ("ten" -> 10), quoted strings
  * stay quoted, anything else is kept verbatim as an identifier.
  */
function renderConditionValue(raw: string): string {
  const value = raw.trim().replace(/[.,]+$/, '');
  if (!value) {
    return value;
  }
  if (/^["'].+["']$/.test(value)) {
    return value;
  }
  const num = parseNumber(value);
  return num !== undefined ? String(num) : value;
}

/**
  * Parse a spoken breakpoint condition ("count is over 10", "x equals y",
  * "done") into a debug-adapter expression ("count > 10", "x === y",
  * "done"). Returns undefined only for an empty condition.
  *
  * Deliberately small: one comparison between a name and a value, or a
  * bare truthy expression. Anything it cannot recognise is returned
  * verbatim, so the debug adapter — not the parser — is the judge of
  * whether the expression is valid, and the spoken confirmation always
  * says exactly what condition was set.
  */
const CONDITION_PATTERNS: [RegExp, string][] = [
    [/(.+?)\s+is\s+greater than or equal to\s+(.+)/, '>='],
    [/(.+?)\s+is\s+at least\s+(.+)/, '>='],
    [/(.+?)\s+is\s+less than or equal to\s+(.+)/, '<='],
    [/(.+?)\s+is\s+at most\s+(.+)/, '<='],
    [/(.+?)\s+is\s+greater than\s+(.+)/, '>'],
    [/(.+?)\s+is\s+more than\s+(.+)/, '>'],
    [/(.+?)\s+is\s+over\s+(.+)/, '>'],
    [/(.+?)\s+is\s+above\s+(.+)/, '>'],
    [/(.+?)\s+is\s+less than\s+(.+)/, '<'],
    [/(.+?)\s+is\s+under\s+(.+)/, '<'],
    [/(.+?)\s+is\s+below\s+(.+)/, '<'],
    [/(.+?)\s+is\s+not equal to\s+(.+)/, '!=='],
    [/(.+?)\s+does not equal\s+(.+)/, '!=='],
    [/(.+?)\s+is not\s+(.+)/, '!=='],
    [/(.+?)\s+is\s+equal to\s+(.+)/, '==='],
    [/(.+?)\s+equals\s+(.+)/, '==='],
    [/(.+?)\s+is\s+(.+)/, '==='],
];

export function parseCondition(text: string): string | undefined {
  const condition = text.trim().toLowerCase();
  if (!condition) {
    return undefined;
  }
  for (const [pattern, operator] of CONDITION_PATTERNS) {
    const match = condition.match(pattern);
    if (match) {
      const left = match[1].trim();
      const right = renderConditionValue(match[2]);
      if (left && right) {
        return `${left} ${operator} ${right}`;
      }
    }
  }
  // A bare expression ("break when done") is a truthy condition as-is.
  return condition;
}

/** Strip wake words, politeness and punctuation so matching stays simple. */
export function normalizeTranscript(input: string): string {
  let text = input.trim().toLowerCase();
  text = text.replace(/[.!?]+$/, '');
  // Wake words and politeness, in any order and repeated ("hey blind
  // coders, please save", "please please save"), with the comma STT
  // often puts after them.
  let previous: string;
  do {
    previous = text;
    text = text.replace(/^(?:hey|okay|ok|blind coders|please)[,\s]+/, '');
  } while (text !== previous);
  // Trailing politeness ("save please", "go to line 42 please",
  // "cancel replace please") — but not after a dictate verb, where
  // "please" may be the text being dictated ("type please"). Repeated
  // politeness and punctuation stranded before it ("save please
  // please", "save! please") strip too, so normalizing twice is the
  // same as normalizing once.
  if (!/^(?:dictate|type|insert|likho|bolo|लिखो|बोलो)\s/.test(text)) {
    do {
      previous = text;
      text = text.replace(/[,\s]+please$/, '').replace(/[.!?]+$/, '');
    } while (text !== previous);
  }
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

/**
  * Does this (normalized) transcript look like a natural-language code
  * request? These patterns mirror the generators in codegen.ts. They are
  * deliberately anchored on code verbs ("make a function", "log",
  * "return") so ordinary dictation and the other command families never
  * match — e.g. "type const x equals 5" stays dictation, and "go to
  * class user" stays a symbol jump.
  */
export function isCodeGenRequest(text: string): boolean {
  return (
    /^(?:make|create|add|write|define)?\s*(?:a\s+)?function\s+(?:called\s+|named\s+)?.+/.test(
      text,
    ) ||
    /^(?:create|make|add|declare|define|set)\b.*\b(?:variable|constant)\b/.test(
      text,
    ) ||
    // "set verbosity/speech rate/font size/language to …" are settings
    // commands (below), not code generation.
    (/^set\s+[a-z][a-z0-9 ]*\s+to\s+.+/.test(text) &&
      !/^set\s+(?:verbosity|speech rate|speaking rate|voice rate|font size|text size|language)\b/.test(
        text,
      )) ||
    /^(?:create|make|add|define)?\s*(?:a\s+)?class\s+(?:called\s+|named\s+)?.+/.test(
      text,
    ) ||
    /^(?:add|create|make)?\s*(?:an?\s+)?if\s+statement\b/.test(text) ||
    /^(?:add|create|make)?\s*if\s+.+/.test(text) ||
    /^(?:add|create|make)?\s*(?:a\s+)?(?:for\s+loop|loop)\s+(?:over|through|from)\b/.test(
      text,
    ) ||
    /^(?:add|create|make)?\s*(?:a\s+)?for\s+each\s+\w+\s+in\s+.+/.test(text) ||
    /^(?:add|create|make)?\s*(?:a\s+)?while\s+(?:loop\s+)?.+/.test(text) ||
    /^(?:add\s+)?(?:a\s+)?console\s+log\b/.test(text) ||
    /^(?:add\s+)?(?:a\s+)?(?:log|print)\s+.+/.test(text) ||
    /^(?:add\s+)?(?:a\s+)?comment\s+.+/.test(text) ||
    /^return\s+.+/.test(text)
  );
}

/** Parse one (already transcribed) voice command into an Intent.
  * `macros` are the user's taught phrases; a transcript that matches one
  * runs it — but only after every built-in intent has had its chance, so
  * a taught phrase can never shadow a built-in command. */
/**
  * Pull a URL out of a normalized transcript ("read this page
  * http://localhost:3000", "preview example.com"). Bare hostnames get
  * an http:// prefix; anything without a scheme, a localhost prefix or
  * a dot is not a URL, so "read this page" on its own returns
  * undefined and the caller falls back to the previewUrl setting.
  */
export function extractSpokenUrl(text: string): string | undefined {
  for (const rawToken of text.split(' ')) {
    const token = rawToken.replace(/^["']|["']$/g, '');
    if (!token) {
      continue;
    }
    if (/^https?:\/\/\S+$/.test(token)) {
      return token;
    }
    if (/^localhost(?::\d+)?(?:\/\S*)?$/.test(token)) {
      return `http://${token}`;
    }
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/.test(token)) {
      return `http://${token}`;
    }
  }
  return undefined;
}

/**
  * A captured argument that is really just the command's own scaffolding
  * ("commit karo" -> message "karo", "checkout branch" -> branch
  * "branch", "open file" -> file "file") or carries a Hindi negation
  * ("auth mat kholo" = do NOT open auth). Acting on either would do
  * the opposite of, or something other than, what was said, so callers
  * treat these as no match and the transcript falls through to unknown.
  */
const PLACEHOLDER_ARGS = new Set([
  'karo', 'करो', 'message', 'branch', 'ब्रांच',
  'file', 'the file', 'the', 'फ़ाइल', 'फाइल',
]);

function isPlaceholderArg(arg: string): boolean {
  const tokens = arg.split(' ');
  if (
    tokens.some(
      (t) => t === 'mat' || t === 'मत' || t === 'nahi' || t === 'nahin' || t === 'नहीं',
    )
  ) {
    return true;
  }
  return PLACEHOLDER_ARGS.has(arg);
}

/**
 * A spoken tab target: a number ("2", "two", "दो", "do"), an ordinal
 * ("second", "दूसरा", "dusra"; "last"/"आखिरी" is index -1, resolved
 * by the handler against the live tab count), or a name. A target
 * carrying a negation ("auth mat band karo" reached here as a name)
 * is refused — acting on it would do the opposite of what was said.
 */
const TAB_ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
  last: -1,
  'पहला': 1, 'पहली': 1, 'दूसरा': 2, 'दूसरी': 2, 'तीसरा': 3,
  'तीसरी': 3, 'चौथा': 4, 'चौथी': 4, 'पांचवां': 5, 'आखिरी': -1,
  'अंतिम': -1,
  pehla: 1, pehli: 1, dusra: 2, dusri: 2, doosra: 2, teesra: 3,
  teesri: 3, chautha: 4, chauthi: 4, paanchva: 5, aakhiri: -1,
  antim: -1,
};

function parseTabTarget(
  raw: string,
): { name: string } | { index: number } | undefined {
  const target = raw.replace(/^[\"']|[\"']$/g, '').trim();
  if (!target || isPlaceholderArg(target)) {
    return undefined;
  }
  const ordinal = ownValue(TAB_ORDINALS, target);
  if (ordinal !== undefined) {
    return { index: ordinal };
  }
  const index = parseNumber(target);
  if (index !== undefined && index >= 1) {
    return { index };
  }
  return { name: target };
}

/** Normalized macro phrases, cached per macro object (phrase re-checked). */
const macroPhraseCache = new WeakMap<MacroLike, { phrase: string; normalized: string }>();

function normalizedMacroPhrase(macro: MacroLike): string {
  let cached = macroPhraseCache.get(macro);
  if (!cached || cached.phrase !== macro.phrase) {
    cached = { phrase: macro.phrase, normalized: normalizeTranscript(macro.phrase) };
    macroPhraseCache.set(macro, cached);
  }
  return cached.normalized;
}

/**
 * Parameterized Hindi notes, split out of parseVoiceCommand: that
 * function is near TypeScript's control-flow size limit, so new
 * command families land in helpers like this one and the big
 * function only calls them. Returns undefined when the transcript
 * is not a Hindi notes command.
 */
function parseHindiNotesCommand(
  text: string,
  raw: string,
): Intent | undefined {
  // Parameterized Hindi notes: "नोट जोड़ो <thought>" / "note jodo
  // <thought>" journals the rest verbatim (the thought itself may be
  // in either language); "नोट तीन पढ़ो" / "note teen padho" reads by
  // number and "नोट token पढ़ो" by keyword, same for हटाओ / hatao.
  // Exact table entries above ("नोट पढ़ो", "is line ka note hatao")
  // still win, and a negated delete ("note mat hatao" = do NOT
  // delete) is refused outright instead of deleting by keyword.
  const hindiAddNoteMatch =
    text.match(/^(?:इस लाइन पर|इस फ़ाइल में|इस फाइल में)?\s*नोट (?:जोड़ो|लिखो) (.+)$/) ||
    text.match(/^(?:is line par|is file mein)?\s*note (?:jodo|likho) (.+)$/);
  if (hindiAddNoteMatch) {
    const body = hindiAddNoteMatch[1].replace(/^["']|["']$/g, '').trim();
    if (isUsableNoteText(body)) {
      return { type: 'addNote', text: body };
    }
    return { type: 'addNote' };
  }
  const hindiReadNoteMatch =
    text.match(/^नोट (.+?) पढ़ो$/) || text.match(/^note (.+?) padho$/);
  if (hindiReadNoteMatch) {
    const arg = hindiReadNoteMatch[1].trim();
    const number = parseNumber(arg);
    if (number !== undefined && number >= 1) {
      return { type: 'readNote', number };
    }
    if (arg && !isPlaceholderArg(arg)) {
      return { type: 'readNote', keyword: arg };
    }
    return { type: 'unknown', raw };
  }
  const hindiDeleteNoteMatch =
    text.match(/^नोट (.+?) हटाओ$/) || text.match(/^note (.+?) hatao$/);
  if (hindiDeleteNoteMatch) {
    const arg = hindiDeleteNoteMatch[1].trim();
    if (['मत', 'नहीं', 'mat', 'nahin', 'nahi'].includes(arg)) {
      return { type: 'unknown', raw };
    }
    const number = parseNumber(arg);
    if (number !== undefined && number >= 1) {
      return { type: 'deleteNote', number };
    }
    if (arg && !isPlaceholderArg(arg)) {
      return { type: 'deleteNote', keyword: arg };
    }
    return { type: 'unknown', raw };
  }
  return undefined;
}

/**
 * English voice-notes / journal commands, split out of
 * parseVoiceCommand for the same size reason as the Hindi helper
 * above. Called at the bookmarks/clipboard point in the big
 * function, before "open file", so ordering against the other
 * families is unchanged. Returns undefined when the transcript is
 * not a notes command.
 */
function parseEnglishNotesCommand(
  text: string,
  raw: string,
): Intent | undefined {
  // --- Voice notes / journal ---------------------------------------------
  // Spoken thoughts journaled with the cursor's file and line ("add
  // note check the token expiry", later "notes for this file" /
  // "read note 3"). List/read/delete are checked before add so a
  // thought that merely starts with those words is never journaled
  // by mistake, and the whole block sits before "open file" so
  // "read note about login" is never a file or symbol. A bare "add
  // a note" reaches the handler with no text, which teaches the
  // form instead of journaling the scaffolding.
  if (
    text === 'list notes' ||
    text === 'list my notes' ||
    text === 'show notes' ||
    text === 'show my notes' ||
    text === 'my notes' ||
    text === 'read notes' ||
    text === 'read my notes' ||
    text === 'what notes do i have' ||
    text === 'list journal' ||
    text === 'read journal' ||
    text === 'read my journal' ||
    text === 'my journal' ||
    text === 'journal entries'
  ) {
    return { type: 'listNotes' };
  }
  if (
    text === 'notes for this file' ||
    text === 'notes in this file' ||
    text === 'list notes for this file' ||
    text === 'read notes for this file' ||
    text === 'show notes for this file'
  ) {
    return { type: 'listNotes', scope: 'file' };
  }
  if (
    text === 'notes on this line' ||
    text === 'notes for this line' ||
    text === 'list notes on this line' ||
    text === 'read notes on this line' ||
    text === 'show notes on this line'
  ) {
    return { type: 'listNotes', scope: 'line' };
  }
  if (
    text === 'read note' ||
    text === 'read latest note' ||
    text === 'read the latest note' ||
    text === 'read last note' ||
    text === 'read the last note'
  ) {
    return { type: 'readNote', latest: true };
  }
  if (
    text === 'read note on this line' ||
    text === 'read the note on this line' ||
    text === 'read this note'
  ) {
    return { type: 'readNote', thisLine: true };
  }
  const readNoteAboutMatch = text.match(
    /^read (?:the )?note (?:about|mentioning|containing) (.+)$/,
  );
  if (readNoteAboutMatch) {
    const keyword = readNoteAboutMatch[1].replace(/^["']|["']$/g, '').trim();
    if (keyword && !isPlaceholderArg(keyword)) {
      return { type: 'readNote', keyword };
    }
    return { type: 'unknown', raw };
  }
  const readNoteMatch = text.match(/^read (?:the )?note (.+)$/);
  if (readNoteMatch) {
    const number = parseNumber(readNoteMatch[1].trim());
    if (number !== undefined && number >= 1) {
      return { type: 'readNote', number };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'delete latest note' ||
    text === 'delete the latest note' ||
    text === 'delete last note' ||
    text === 'remove latest note' ||
    text === 'remove last note'
  ) {
    return { type: 'deleteNote', latest: true };
  }
  if (
    text === 'delete note on this line' ||
    text === 'delete the note on this line' ||
    text === 'remove note on this line' ||
    text === 'delete this note'
  ) {
    return { type: 'deleteNote', thisLine: true };
  }
  const deleteNoteAboutMatch = text.match(
    /^(?:delete|remove) (?:the )?note (?:about|mentioning|containing) (.+)$/,
  );
  if (deleteNoteAboutMatch) {
    const keyword = deleteNoteAboutMatch[1]
      .replace(/^["']|["']$/g, '')
      .trim();
    if (keyword && !isPlaceholderArg(keyword)) {
      return { type: 'deleteNote', keyword };
    }
    return { type: 'unknown', raw };
  }
  const deleteNoteMatch = text.match(
    /^(?:delete|remove) (?:the )?note (.+)$/,
  );
  if (deleteNoteMatch) {
    const number = parseNumber(deleteNoteMatch[1].trim());
    if (number !== undefined && number >= 1) {
      return { type: 'deleteNote', number };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'add a note' ||
    text === 'add note' ||
    text === 'take a note' ||
    text === 'make a note' ||
    text === 'new note' ||
    text === 'add journal entry' ||
    text === 'add a journal entry'
  ) {
    return { type: 'addNote' };
  }
  const addNoteMatch =
    text.match(
      /^(?:add|take|make|write|create) (?:a )?(?:note|journal entry)(?: for this (?:line|file)| on this line)?[:\s]+(?:saying\s+)?(.+)$/,
    ) ||
    text.match(/^note that (.+)$/) ||
    text.match(/^note:\s*(.+)$/);
  if (addNoteMatch) {
    const body = addNoteMatch[1].replace(/^["']|["']$/g, '').trim();
    if (isUsableNoteText(body)) {
      return { type: 'addNote', text: body };
    }
    return { type: 'addNote' };
  }
  return undefined;
}

export function parseVoiceCommand(input: string, macros: MacroLike[] = []): Intent {
  const raw = input.trim();
  const text = normalizeTranscript(raw);
  if (!text) {
    return { type: 'unknown', raw };
  }

  // --- Help: discoverability for a user who cannot scan a menu ----------
  // Exact phrases only, so "help me fix this" is not hijacked; a topic
  // follows "help with/on/for …" ("help with git"). Hindi: मदद / madad.
  if (
    text === 'help' ||
    text === 'help me' ||
    text === 'what can i say' ||
    text === 'what can you do' ||
    text === 'how do i use this' ||
    text === 'मदद' ||
    text === 'madad'
  ) {
    return { type: 'help' };
  }
  if (
    text === 'getting started' ||
    text === 'welcome tour' ||
    text === 'how do i start'
  ) {
    return { type: 'welcome' };
  }
  const helpTopicMatch = /^help (?:with|on|for) (.+)$/.exec(text);
  if (helpTopicMatch) {
    return { type: 'help', topic: helpTopicMatch[1].trim() };
  }

  // --- Guided tutorial ---------------------------------------------------
  // Exact phrases only, like help: "start tutorial" teaches, but a
  // sentence merely containing the word must not hijack the lesson
  // state. "Continue tutorial" resumes the persisted lesson.
  if (
    text === 'start tutorial' ||
    text === 'start the tutorial' ||
    text === 'begin tutorial' ||
    text === 'begin the tutorial' ||
    text === 'guided tutorial' ||
    text === 'start guided tutorial' ||
    text === 'take the tutorial' ||
    text === 'resume tutorial' ||
    text === 'continue tutorial' ||
    text === 'tutorial'
  ) {
    return { type: 'startTutorial' };
  }
  if (
    text === 'next lesson' ||
    text === 'next tutorial lesson' ||
    text === 'go to next lesson' ||
    text === 'go to the next lesson'
  ) {
    return { type: 'nextTutorialLesson' };
  }
  if (
    text === 'previous lesson' ||
    text === 'prev lesson' ||
    text === 'previous tutorial lesson' ||
    text === 'go to previous lesson' ||
    text === 'go back a lesson'
  ) {
    return { type: 'previousTutorialLesson' };
  }
  if (
    text === 'repeat lesson' ||
    text === 'repeat the lesson' ||
    text === 'repeat this lesson' ||
    text === 'current lesson' ||
    text === 'what lesson am i on'
  ) {
    return { type: 'repeatTutorialLesson' };
  }
  if (
    text === 'tutorial practice' ||
    text === 'practice prompt' ||
    text === 'what is the practice' ||
    text === 'repeat practice'
  ) {
    return { type: 'tutorialPractice' };
  }
  if (
    text === 'tutorial progress' ||
    text === 'my tutorial progress' ||
    text === 'how far am i in the tutorial'
  ) {
    return { type: 'tutorialProgress' };
  }
  if (
    text === 'restart tutorial' ||
    text === 'restart the tutorial' ||
    text === 'start tutorial over' ||
    text === 'redo tutorial'
  ) {
    return { type: 'restartTutorial' };
  }

  // --- Session recap / undo history / repeat ---------------------------
  // "What did I do" answers from the in-memory session tracker (see
  // sessionRecap.ts): commands, files edited, tests, commits. Exact
  // phrases only, so "what did i do wrong" stays an explain question.
  if (
    text === 'what did i do' ||
    text === 'what have i done' ||
    text === 'what did i do so far' ||
    text === 'what have i done so far' ||
    text === 'what did i do today' ||
    text === 'session recap' ||
    text === 'recap' ||
    text === 'recap my session' ||
    text === 'summarize my session' ||
    text === 'summary of my session'
  ) {
    return { type: 'sessionRecap' };
  }
  if (
    text === 'undo history' ||
    text === 'show undo history' ||
    text === 'what did i undo' ||
    text === 'what can i undo'
  ) {
    return { type: 'undoHistory' };
  }
  // Editor undo/redo. "undo this change" / "undo this hunk" stay with
  // diff review below — those revert a reviewed hunk, not the last edit.
  if (
    text === 'undo' ||
    text === 'undo that' ||
    text === 'undo my last edit' ||
    text === 'undo last edit' ||
    text === 'undo the last edit' ||
    text === 'take that back'
  ) {
    return { type: 'undoEdit' };
  }
  if (
    text === 'redo' ||
    text === 'redo that' ||
    text === 'redo my last edit' ||
    text === 'redo last edit' ||
    text === 'redo the last edit' ||
    text === 'bring that back'
  ) {
    return { type: 'redoEdit' };
  }
  if (
    text === 'repeat' ||
    text === 'repeat that' ||
    text === 'say that again' ||
    text === 'say it again' ||
    text === 'what did you say' ||
    text === 'repeat last announcement' ||
    text === 'repeat the last announcement' ||
    text === 'come again'
  ) {
    return { type: 'repeatAnnouncement' };
  }

  // --- Understand: outline, explain, usages, errors ----------------------
  // These sit before "go to symbol" / "read problems" below: "what's in
  // this file" and "where is this used" must not fall through to the
  // generic symbol or problem handlers.
  if (text === 'explain with muse') {
    return { type: 'explainWithMuse' };
  }
  if (text === 'ask muse about this error') {
    return { type: 'askMuseAboutError' };
  }
  // AI explanation of the current error is opt-in by phrase: the plain
  // "explain this error" below stays deterministic and offline.
  if (
    text === 'explain this error with ai' ||
    text === 'explain the current error with ai' ||
    text === 'explain this error using ai' ||
    text === 'ask ai about this error' ||
    text === 'ask the ai about this error'
  ) {
    return { type: 'askMuseAboutError' };
  }
  // Follow-ups talk about the last Muse explanation. "ask a follow-up"
  // takes the question after it ("ask a follow-up, why is it slow?");
  // bare "ask a follow-up" has no question, so the handler prompts for
  // one. "explain more" is the same flow with a preset question.
  // Speech recognition may drop the hyphen, so "follow up" matches too.
  const followUpMatch = /^ask a follow[- ]?up(?:[,\s]+(.*))?$/.exec(text);
  if (followUpMatch) {
    return { type: 'askMuseFollowUp', question: (followUpMatch[1] ?? '').trim() };
  }
  if (
    text === 'explain more' ||
    text === 'explain more about this' ||
    text === 'tell me more' ||
    text === 'tell me more about this'
  ) {
    return { type: 'explainMore' };
  }
  // --- Muse review + fix suggestion (two-step: propose, then confirm) ---
  // These sit here with the other Muse phrases so "review this file"
  // never falls through to the diff-review ("review changes") handler.
  if (
    text === 'review this file with muse' ||
    text === 'review this file' ||
    text === 'review the file with muse' ||
    text === 'review the file' ||
    text === 'review the current file with muse' ||
    text === 'ask muse to review this file' ||
    text === 'review with muse'
  ) {
    return { type: 'reviewFileWithMuse' };
  }
  if (
    text === 'suggest a fix' ||
    text === 'suggest a fix with muse' ||
    text === 'suggest a fix for this' ||
    text === 'suggest a fix for this error' ||
    text === 'how do i fix this' ||
    text === 'how can i fix this' ||
    text === 'propose a fix'
  ) {
    return { type: 'suggestFix' };
  }
  // --- AI selection explain / fix preview -------------------------------
  // Selection wording is explicit in every phrase, so these never
  // steal "explain this function" or "generate tests for this
  // function" (which write immediately) from their handlers below.
  // Simplify / error handling / test generation only preview; the
  // confirm phrases further down (and bare yes/no while a preview is
  // pending) are what apply or write anything.
  if (
    text === 'explain the selection' ||
    text === 'explain selection' ||
    text === 'explain this selection' ||
    text === 'explain the selected code' ||
    text === 'explain selected code' ||
    text === 'explain the selection with ai' ||
    text === 'explain the selection with muse' ||
    text === 'what does the selected code do'
  ) {
    return { type: 'explainSelection' };
  }
  if (
    text === 'simplify the selection' ||
    text === 'simplify selection' ||
    text === 'simplify this selection' ||
    text === 'simplify the selected code' ||
    text === 'simplify selected code' ||
    text === 'simplify this code' ||
    text === 'make this code simpler' ||
    text === 'make the selected code simpler'
  ) {
    return { type: 'simplifySelection' };
  }
  if (
    text === 'add error handling' ||
    text === 'add error handling to this' ||
    text === 'add error handling to the selection' ||
    text === 'add error handling to this selection' ||
    text === 'add error handling to this function' ||
    text === 'add error handling to the selected code' ||
    text === 'wrap this in try catch' ||
    text === 'wrap the selection in try catch'
  ) {
    return { type: 'addErrorHandling' };
  }
  if (
    text === 'preview tests for this function' ||
    text === 'preview generated tests' ||
    text === 'preview tests' ||
    text === 'generate tests for this function with preview' ||
    text === 'generate tests with preview' ||
    text === 'show me the tests before writing them'
  ) {
    return { type: 'generateTestsPreview' };
  }
  if (
    text === 'confirm preview' ||
    text === 'confirm the preview' ||
    text === 'confirm ai preview' ||
    text === 'apply the preview' ||
    text === 'yes apply the preview'
  ) {
    return { type: 'confirmAiPreview' };
  }
  if (
    text === 'cancel preview' ||
    text === 'cancel the preview' ||
    text === 'cancel ai preview' ||
    text === 'discard the preview' ||
    text === 'do not apply the preview' ||
    text === "don't apply the preview"
  ) {
    return { type: 'cancelAiPreview' };
  }
  // --- Pending confirmations (bare yes/no) ------------------------------
  // "yes" / "no" / "apply the fix" / "cancel fix" answer the most
  // recent pending offer: a TDD fix, a Muse fix, or a "go there"
  // target. Without this, the first phrase block below would claim
  // them for one feature and the other features' documented confirm
  // phrases would silently stop working (see pendingConfirm.ts).
  // With nothing pending this block does not fire, and the defaults
  // below apply (bare "yes" jumps to a pair target, if any).
  const pending = pendingConfirmKind();
  // Hindi yes/no answer a pending offer exactly like English yes/no —
  // a Hindi speaker must be able to confirm or refuse a destructive
  // fix in the language the offer was understood in.
  const isYes =
    text === 'yes' || text === 'हाँ' || text === 'haan' || text === 'han';
  const isNo =
    text === 'no' ||
    text === 'नहीं' ||
    text === 'nahi' ||
    text === 'nahin' ||
    text === 'na';
  if (pending === 'tddFix') {
    if (
      isYes ||
      text === 'yes apply it' ||
      text === 'yes fix it' ||
      text === 'yes do it' ||
      text === 'apply the fix' ||
      text === 'yes apply the fix' ||
      text === 'go ahead'
    ) {
      return { type: 'tddConfirmFix' };
    }
    if (
      isNo ||
      text === 'no do not fix it' ||
      text === "don't fix it" ||
      text === 'do not fix it' ||
      text === 'cancel the fix' ||
      text === 'cancel fix' ||
      text === 'never mind'
    ) {
      return { type: 'tddCancelFix' };
    }
  }
  if (pending === 'museFix') {
    // Bare yes/no (and the other generic confirm wordings) answer the
    // Muse fix while it is pending. Without this they fell through to
    // the pair-programmer default ("yes" -> goThere) or the TDD block
    // ("yes apply it" / "go ahead" -> tddConfirmFix), so the user
    // could neither accept nor refuse the fix they were just offered.
    if (
      isYes ||
      text === 'yes apply it' ||
      text === 'yes do it' ||
      text === 'go ahead' ||
      text === 'confirm fix' ||
      text === 'confirm the fix' ||
      text === 'apply the fix' ||
      text === 'apply fix' ||
      text === 'yes apply the fix' ||
      text === 'yes fix it'
    ) {
      return { type: 'confirmFix' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel fix' ||
      text === 'cancel the fix' ||
      text === 'discard the fix' ||
      text === 'do not apply the fix' ||
      text === "don't apply the fix"
    ) {
      return { type: 'cancelFix' };
    }
  }
  if (pending === 'pasteClipboard') {
    // A proposed paste ("clipboard has … say yes to paste") claims
    // bare yes/no while it is pending — otherwise "yes" would jump
    // to a pair target and "paste it" would re-propose forever.
    if (
      isYes ||
      text === 'yes paste' ||
      text === 'yes paste it' ||
      text === 'yes paste that' ||
      text === 'paste it' ||
      text === 'confirm paste' ||
      text === 'confirm the paste' ||
      text === 'go ahead' ||
      text === 'हाँ पेस्ट करो' ||
      text === 'haan paste karo'
    ) {
      return { type: 'confirmPaste' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel paste' ||
      text === 'cancel the paste' ||
      text === "don't paste" ||
      text === 'do not paste' ||
      text === 'पेस्ट मत करो' ||
      text === 'paste mat karo'
    ) {
      return { type: 'cancelPaste' };
    }
  }
  if (pending === 'replace') {
    // A previewed replace ("3 matches … say confirm replace, or
    // yes") claims bare yes/no while it is pending — in Hindi too.
    // "yes replace it" means this replace here, not the app
    // builder's overwrite offer, which is only reached when no
    // replace preview is waiting.
    if (
      isYes ||
      text === 'yes replace' ||
      text === 'yes replace it' ||
      text === 'yes, replace it' ||
      text === 'yes replace them' ||
      text === 'confirm replace' ||
      text === 'confirm the replace' ||
      text === 'do the replace' ||
      text === 'go ahead'
    ) {
      return { type: 'confirmReplace' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel replace' ||
      text === 'cancel the replace' ||
      text === "don't replace" ||
      text === 'do not replace' ||
      text === "don't replace it" ||
      text === 'do not replace it'
    ) {
      return { type: 'cancelReplace' };
    }
  }
  if (pending === 'fileOperation') {
    // A proposed create/rename/delete ("Delete src/old.js? Say yes")
    // claims bare yes/no while pending — in Hindi too, since the
    // proposal may have been asked for in Hindi. Nothing is created,
    // renamed or deleted until this yes arrives.
    if (
      isYes ||
      text === 'yes do it' ||
      text === 'yes create it' ||
      text === 'yes delete it' ||
      text === 'yes rename it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm file operation' ||
      text === 'हाँ हटाओ' ||
      text === 'हाँ बनाओ' ||
      text === 'haan hatao' ||
      text === 'haan banao'
    ) {
      return { type: 'confirmFileOperation' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel file operation' ||
      text === 'मत हटाओ' ||
      text === 'mat hatao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelFileOperation' };
    }
  }
  if (pending === 'branchSwitch') {
    // A dirty-tree branch switch ("3 uncommitted changes. Switch to
    // feature-x anyway?") claims bare yes/no while pending — Hindi
    // too. Nothing switches until this yes arrives.
    if (
      isYes ||
      text === 'yes switch' ||
      text === 'yes switch branch' ||
      text === 'switch anyway' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm switch' ||
      text === 'हाँ बदलो' ||
      text === 'haan badlo'
    ) {
      return { type: 'gitConfirmCheckout' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel switch' ||
      text === 'stay here' ||
      text === 'no stay here' ||
      text === 'no, stay here' ||
      text === 'do not switch' ||
      text === "don't switch" ||
      text === 'मत बदलो' ||
      text === 'mat badlo' ||
      text === 'यहीं रहो' ||
      text === 'yaheen raho'
    ) {
      return { type: 'gitCancelCheckout' };
    }
  }
  if (pending === 'terminalCommand') {
    // A destructive terminal command was read back ("That deletes
    // files. Say yes to run it") — bare yes/no, Hindi included,
    // answers it. Nothing was typed into the terminal yet.
    if (
      isYes ||
      text === 'yes run it' ||
      text === 'yes do it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm terminal command' ||
      text === 'run it' ||
      text === 'हाँ चलाओ' ||
      text === 'haan chalao'
    ) {
      return { type: 'confirmTerminalCommand' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel terminal command' ||
      text === "don't run it" ||
      text === 'do not run it' ||
      text === 'मत चलाओ' ||
      text === 'mat chalao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelTerminalCommand' };
    }
  }
  if (pending === 'killTerminal') {
    // Killing a terminal always asks first; bare yes/no answers it.
    if (
      isYes ||
      text === 'yes kill it' ||
      text === 'yes close it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm kill terminal' ||
      text === 'kill it' ||
      text === 'हाँ बंद करो' ||
      text === 'haan band karo'
    ) {
      return { type: 'confirmKillTerminal' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel kill terminal' ||
      text === "don't kill it" ||
      text === 'do not kill it' ||
      text === 'बंद मत करो' ||
      text === 'band mat karo' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelKillTerminal' };
    }
  }
  if (pending === 'renameSymbol') {
    // A previewed rename ("login to signIn, 4 places in 2 files.
    // Say confirm rename, or yes") claims bare yes/no while pending.
    // Nothing is renamed until this yes arrives.
    if (
      isYes ||
      text === 'yes rename' ||
      text === 'yes rename it' ||
      text === 'rename it' ||
      text === 'confirm rename' ||
      text === 'confirm the rename' ||
      text === 'do the rename' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ नाम बदलो' ||
      text === 'नाम बदल दो' ||
      text === 'haan naam badlo' ||
      text === 'naam badal do'
    ) {
      return { type: 'confirmRename' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel rename' ||
      text === 'cancel the rename' ||
      text === "don't rename" ||
      text === 'do not rename' ||
      text === "don't rename it" ||
      text === 'do not rename it' ||
      text === 'नाम मत बदलो' ||
      text === 'naam mat badlo'
    ) {
      return { type: 'cancelRename' };
    }
  }
  if (pending === 'quickFixChoice') {
    // A spoken quick-fix list is waiting for a choice: a bare number
    // or ordinal ("two", "second", "2") picks that fix, which is
    // then read back for a yes — choosing is not applying.
    const bareNumber = parseNumber(text);
    if (bareNumber !== undefined && bareNumber >= 1 && bareNumber <= 99) {
      return { type: 'applyQuickFix', choice: bareNumber };
    }
    if (
      /^(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|पहला|पहली|दूसरा|दूसरी|तीसरा|तीसरी|चौथा|चौथी|आखिरी|pehla|pehli|dusra|dusri|doosra|teesra|teesri|chautha|chauthi|aakhiri)$/.test(
        text,
      )
    ) {
      return { type: 'applyQuickFix', choice: text };
    }
    if (isNo || text === 'never mind' || text === 'nevermind' || text === 'cancel') {
      return { type: 'cancelQuickFix' };
    }
  }
  if (pending === 'quickFix') {
    // A previewed quick fix claims bare yes/no while pending, in
    // the same words its preview offered.
    if (
      isYes ||
      text === 'yes apply it' ||
      text === 'apply it' ||
      text === 'apply the quick fix' ||
      text === 'apply quick fix' ||
      text === 'confirm quick fix' ||
      text === 'confirm the quick fix' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ फिक्स लगाओ' ||
      text === 'फिक्स लगाओ' ||
      text === 'haan fix lagao' ||
      text === 'fix lagao'
    ) {
      return { type: 'confirmQuickFix' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel quick fix' ||
      text === 'cancel the quick fix' ||
      text === "don't apply it" ||
      text === 'do not apply it' ||
      text === "don't apply the quick fix" ||
      text === 'do not apply the quick fix' ||
      text === 'फिक्स मत लगाओ' ||
      text === 'fix mat lagao'
    ) {
      return { type: 'cancelQuickFix' };
    }
  }
  if (pending === 'testCommand') {
    // An unknown-runner test command was read back ("I could not tell
    // which runner… The command is: npm test -- './auth.test.js'.
    // Say yes to run it") — bare yes/no, Hindi included, answers it.
    // Nothing was typed into the terminal yet.
    if (
      isYes ||
      text === 'yes run it' ||
      text === 'yes run the tests' ||
      text === 'yes do it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm test command' ||
      text === 'run it' ||
      text === 'हाँ टेस्ट चलाओ' ||
      text === 'haan test chalao'
    ) {
      return { type: 'confirmTestCommand' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel test command' ||
      text === "don't run it" ||
      text === 'do not run it' ||
      text === 'टेस्ट मत चलाओ' ||
      text === 'test mat chalao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelTestCommand' };
    }
  }
  if (pending === 'packageInstall') {
    // A package install was read back exactly ("The command is:
    // npm install lodash. Say yes to install it") — bare yes/no,
    // Hindi included, answers it. Nothing was typed yet.
    if (
      isYes ||
      text === 'yes install it' ||
      text === 'yes install' ||
      text === 'install it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm install' ||
      text === 'confirm the install' ||
      text === 'हाँ इंस्टॉल करो' ||
      text === 'haan install karo'
    ) {
      return { type: 'confirmInstallPackage' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel install' ||
      text === 'cancel the install' ||
      text === "don't install it" ||
      text === 'do not install it' ||
      text === 'इंस्टॉल मत करो' ||
      text === 'install mat karo' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelInstallPackage' };
    }
  }
  if (pending === 'runTask') {
    // An unknown task name was answered with the closest known
    // entry (or "build" with no build task was answered with the
    // npm fallback) and read back — bare yes/no, Hindi included,
    // answers it. Nothing has run yet.
    if (
      isYes ||
      text === 'yes run it' ||
      text === 'yes run the task' ||
      text === 'run it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm task' ||
      text === 'confirm run task' ||
      text === 'हाँ टास्क चलाओ' ||
      text === 'haan task chalao'
    ) {
      return { type: 'confirmRunTask' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel task run' ||
      text === "don't run it" ||
      text === 'do not run it' ||
      text === 'टास्क मत चलाओ' ||
      text === 'task mat chalao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelRunTask' };
    }
  }
  if (pending === 'deleteLine') {
    // A line was read back ("Delete line 5: …? Say yes to delete
    // it, or no to keep it") — bare yes/no, Hindi included, answers
    // it. Nothing was deleted yet; "yes delete it" means this line
    // here, not a pending file delete, which is only reached when
    // no line delete is waiting.
    if (
      isYes ||
      text === 'yes delete it' ||
      text === 'yes delete' ||
      text === 'yes delete the line' ||
      text === 'delete it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'confirm delete' ||
      text === 'confirm the delete' ||
      text === 'confirm delete line' ||
      text === 'हाँ लाइन हटाओ' ||
      text === 'हाँ हटाओ' ||
      text === 'haan line hatao' ||
      text === 'haan hatao'
    ) {
      return { type: 'confirmDeleteLine' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel delete' ||
      text === 'cancel the delete' ||
      text === "don't delete it" ||
      text === 'do not delete it' ||
      text === "don't delete the line" ||
      text === 'do not delete the line' ||
      text === 'keep it' ||
      text === 'keep the line' ||
      text === 'लाइन मत हटाओ' ||
      text === 'line mat hatao' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelDeleteLine' };
    }
  }
  if (pending === 'closeTab') {
    // A tab with unsaved changes was named and the loss read out
    // ("auth.js has unsaved changes. Say yes to close without
    // saving, or no to keep it open") — bare yes/no, Hindi
    // included, answers it. Nothing was closed yet.
    if (
      isYes ||
      text === 'yes close it' ||
      text === 'yes close the tab' ||
      text === 'close it' ||
      text === 'close without saving' ||
      text === 'discard and close' ||
      text === 'confirm close tab' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ टैब बंद करो' ||
      text === 'बिना सहेजे बंद करो' ||
      text === 'haan tab band karo' ||
      text === 'bina saheje band karo'
    ) {
      return { type: 'confirmCloseTab' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'cancel close tab' ||
      text === "don't close it" ||
      text === 'do not close it' ||
      text === 'keep it open' ||
      text === 'टैब बंद मत करो' ||
      text === 'टैब रहने दो' ||
      text === 'tab band mat karo' ||
      text === 'tab rehne do' ||
      text === 'रद्द करो' ||
      text === 'radd karo'
    ) {
      return { type: 'cancelCloseTab' };
    }
  }
  if (pending === 'aiPreview') {
    // An AI preview (simplified code, added error handling, or
    // generated tests) was read back — bare yes/no, Hindi included,
    // answers it. Nothing was applied or written yet.
    if (
      isYes ||
      text === 'yes apply it' ||
      text === 'apply it' ||
      text === 'go ahead' ||
      text === 'confirm' ||
      text === 'हाँ प्रीव्यू लगाओ' ||
      text === 'haan preview lagao' ||
      text === 'preview pakka karo'
    ) {
      return { type: 'confirmAiPreview' };
    }
    if (
      isNo ||
      text === 'never mind' ||
      text === 'nevermind' ||
      text === 'cancel' ||
      text === 'प्रीव्यू रद्द करो' ||
      text === 'preview radd karo' ||
      text === 'preview mat lagao'
    ) {
      return { type: 'cancelAiPreview' };
    }
  }
  if (
    text === 'confirm fix' ||
    text === 'confirm the fix' ||
    text === 'apply the fix' ||
    text === 'apply fix' ||
    text === 'yes apply the fix' ||
    text === 'yes fix it'
  ) {
    return { type: 'confirmFix' };
  }
  if (
    text === 'cancel fix' ||
    text === 'cancel the fix' ||
    text === 'discard the fix' ||
    text === 'do not apply the fix' ||
    text === "don't apply the fix"
  ) {
    return { type: 'cancelFix' };
  }
  if (
    text === "what's in this file" ||
    text === 'what is in this file' ||
    text === 'what is in this file?' ||
    text === "what's in this file?" ||
    text === 'list symbols' ||
    text === 'show symbols' ||
    text === 'file outline' ||
    text === 'show outline' ||
    text === 'read the outline' ||
    text === 'outline this file' ||
    text === 'outline' ||
    text === 'what is in this file'
  ) {
    return { type: 'fileOutline' };
  }
  if (
    text === 'list functions' ||
    text === 'list all functions' ||
    text === 'show functions' ||
    text === 'list methods' ||
    text === 'what functions are in this file' ||
    text === 'which functions are in this file' ||
    text === 'functions in this file'
  ) {
    return { type: 'listFunctions' };
  }
  if (
    text === 'list classes' ||
    text === 'list all classes' ||
    text === 'show classes' ||
    text === 'what classes are in this file' ||
    text === 'which classes are in this file' ||
    text === 'classes in this file'
  ) {
    return { type: 'listClasses' };
  }
  if (
    text === 'explain this function' ||
    text === 'explain function' ||
    text === 'explain the function' ||
    text === 'explain this' ||
    text === 'what does this function do' ||
    text === 'what does this do' ||
    text === 'explain the function i am in' ||
    text === "explain what this function does"
  ) {
    return { type: 'explainFunction' };
  }
  if (
    text === 'generate tests for this function with muse' ||
    text === 'generate tests with muse' ||
    text === 'write tests for this function with muse' ||
    text === 'create tests for this function with muse' ||
    text === 'ask muse to generate tests for this function' ||
    text === 'ask muse to generate tests'
  ) {
    return { type: 'generateTestsWithMuse' };
  }
  if (
    text === 'generate tests for this function' ||
    text === 'generate tests for this' ||
    text === 'generate tests' ||
    text === 'generate a test for this function' ||
    text === 'write tests for this function' ||
    text === 'create tests for this function' ||
    text === 'make tests for this function' ||
    text === 'write a test for this function'
  ) {
    return { type: 'generateTests' };
  }
  if (
    text === 'play the structure of this file' ||
    text === 'play the structure' ||
    text === 'play file structure' ||
    text === 'sonify this file' ||
    text === 'sonify this' ||
    text === 'sonify file' ||
    text === 'hear the structure of this file' ||
    text === 'play the structure of the file'
  ) {
    return { type: 'sonifyFile' };
  }
  if (
    text === 'what does this file look like' ||
    text === 'what does this file look like?' ||
    text === 'describe this file' ||
    text === 'describe the structure of this file' ||
    text === 'describe this file structure' ||
    text === 'how is this file structured' ||
    text === 'file structure summary'
  ) {
    return { type: 'describeFileStructure' };
  }
  if (
    text === 'next function in the map' ||
    text === 'next function in the sonified map'
  ) {
    return { type: 'nextSonifiedFunction' };
  }
  if (
    text === 'previous function in the map' ||
    text === 'previous function in the sonified map'
  ) {
    return { type: 'prevSonifiedFunction' };
  }
  if (
    text === 'next function' ||
    text === 'go to next function' ||
    text === 'go to the next function' ||
    text === 'next method'
  ) {
    return { type: 'nextFunction' };
  }
  if (
    text === 'previous function' ||
    text === 'prev function' ||
    text === 'go to previous function' ||
    text === 'go to the previous function' ||
    text === 'previous method'
  ) {
    return { type: 'prevFunction' };
  }
  if (text === 'next class' || text === 'go to the next class') {
    return { type: 'nextClass' };
  }
  if (
    text === 'previous class' ||
    text === 'prev class' ||
    text === 'go to the previous class'
  ) {
    return { type: 'prevClass' };
  }
  if (
    text === 'where is this used' ||
    text === 'where is this used?' ||
    text === 'find usages' ||
    text === 'find usages of this' ||
    text === 'show usages' ||
    text === 'show usages of this' ||
    text === 'who uses this' ||
    text === 'who calls this'
  ) {
    return { type: 'findUsages' };
  }
  // "Where is X handled" is a codebase question, not a usage search —
  // it must be checked before the usages regex below would read
  // "login handled" as a symbol name.
  if (/^where (?:is|are)\s+.+?\s+handled$/.test(text)) {
    return { type: 'askCodebase', question: text };
  }
  const usagesMatch = text.match(
    /^(?:where is|find usages of|show usages of|who uses|who calls)\s+(.+?)(?:\s+used)?$/,
  );
  if (usagesMatch) {
    const name = usagesMatch[1]
      .replace(/^["']|["']$/g, '')
      .replace(/\s+used$/, '')
      .trim();
    if (name) {
      return { type: 'findUsages', name };
    }
  }
  // --- Ask the codebase (pair programmer) --------------------------------
  // These sit before "explain this function" below: "what does this file
  // do" is a file question, not a function explanation, and "where do we
  // handle …" must not fall through to the generic symbol handlers.
  // The whole question is kept so retrieval and Muse both see it.
  const askMatch = text.match(/^ask (?:the )?codebase\s+(.+)$/);
  if (askMatch) {
    const question = askMatch[1].trim();
    if (question) {
      return { type: 'askCodebase', question };
    }
  }
  if (
    /^(?:where do we|how do we)\s+.+/.test(text) ||
    /^how does\s+.+?\s+work$/.test(text)
  ) {
    return { type: 'askCodebase', question: text };
  }
  const whatDoesMatch = text.match(/^what does\s+(?!this\b)(.+?)\s+do$/);
  if (whatDoesMatch) {
    return { type: 'askCodebase', question: text };
  }
  // Workspace summary (languages/lines/TODOs/errors/branch/tests/
  // dependencies) — exact phrases in summaryPhrase.ts, beside the
  // repo tour it must not swallow ("repo overview" stays walkRepo).
  const summaryIntent = parseSummaryPhrase(text);
  if (summaryIntent) {
    return summaryIntent;
  }
  if (
    text === 'walk me through this repo' ||
    text === 'walk me through the repo' ||
    text === 'walk me through this repository' ||
    text === 'walk me through the repository' ||
    text === 'explain this repo' ||
    text === 'explain the repo' ||
    text === 'explain this repository' ||
    text === 'give me a tour of the repo' ||
    text === 'tour of the repo' ||
    text === 'tour the repo' ||
    text === 'how is this repo organized' ||
    text === 'how is this repository organized' ||
    text === 'what is in this repo' ||
    text === 'what is in this repository' ||
    text === 'repo overview' ||
    text === 'overview of the repo' ||
    text === 'overview of this repo'
  ) {
    return { type: 'walkRepo' };
  }
  if (
    text === 'what does this file do' ||
    text === 'what does this file contain' ||
    text === 'explain this file' ||
    text === 'what is this file for' ||
    text === 'what is this file' ||
    text === 'summarize this file' ||
    text === 'summarise this file' ||
    text === 'describe this file'
  ) {
    return { type: 'describeFile' };
  }
  // --- "Go there" follow-up ----------------------------------------------
  // After an ask-the-codebase answer, "go there" / "yes" jumps to the
  // offered file and line; "no" / "never mind" drops the offer. This
  // is the default when nothing else is pending — a pending TDD or
  // Muse fix claims bare "yes" / "no" first (see the pending
  // confirmations block above). The handler says so when there is
  // nothing to go to.
  if (
    text === 'go there' ||
    text === 'take me there' ||
    text === 'yes go there' ||
    text === 'yes take me there' ||
    text === 'yes' ||
    text === 'yes please' ||
    text === 'हाँ' ||
    text === 'haan' ||
    text === 'han' ||
    text === 'show me' ||
    text === 'show me the code' ||
    text === 'take me to it' ||
    text === 'go to it'
  ) {
    return { type: 'goThere' };
  }
  if (
    text === 'no' ||
    text === 'no thanks' ||
    text === 'नहीं' ||
    text === 'nahi' ||
    text === 'nahin' ||
    text === 'na' ||
    text === 'never mind' ||
    text === 'nevermind' ||
    text === 'cancel' ||
    text === "don't go there" ||
    text === 'do not go there'
  ) {
    return { type: 'dismissPending' };
  }
  if (
    text === 'what does this error mean' ||
    text === 'what does that error mean' ||
    text === 'what does this error mean?' ||
    text === 'what does that error mean?' ||
    text === 'explain this error' ||
    text === 'explain the error' ||
    text === 'what does it mean' ||
    text === 'what does the error mean' ||
    text === 'explain the current error'
  ) {
    return { type: 'explainError' };
  }
  // "What works offline" is a status question, not an explain command:
  // "explain this offline" is not a phrase — the existing explain
  // commands already work offline. This one reads the capability
  // matrix aloud.
  if (
    text === 'what works offline' ||
    text === 'what works offline?' ||
    text === 'what works without internet' ||
    text === 'what works without the internet' ||
    text === 'what works without the internet?' ||
    text === 'what can i do offline' ||
    text === 'what can i do offline?' ||
    text === 'offline status' ||
    text === 'what works with no internet'
  ) {
    return { type: 'offlineStatus' };
  }
  // --- Hindi commands ------------------------------------------------------
  // Exact-phrase tables first (see HINDI_COMMANDS / HINGLISH_COMMANDS
  // above). Devanagari cannot collide with the English patterns below,
  // and the Roman phrases are checked here too, before the English
  // sections — so "commit karo fix" is a Hindi commit, not English
  // "commit …" with message "karo fix", and "type karo hello" (dictate)
  // is handled by the Hindi dictate regexes, not English "type …".
  const hindiHit = ownValue(HINDI_COMMANDS, text);
  if (hindiHit) {
    return hindiHit;
  }
  const hinglishHit = ownValue(HINGLISH_COMMANDS, text);
  if (hinglishHit) {
    return hinglishHit;
  }
  const hindiSnippetIntent = parseHindiSnippetPhrase(text, raw);
  if (hindiSnippetIntent) {
    return hindiSnippetIntent;
  }
  // Parameterized Hindi tabs: switch by name/number ("टैब 2 पर जाओ",
  // "auth टैब पर जाओ", "tab do par jao") and close by name/number
  // ("टैब auth बंद करो", "auth tab band karo"). These run before
  // the open-by-name patterns below, whose object-first form
  // ("<name> खोलो") would otherwise claim "टैब auth खोलो" as a file
  // to open. Exact table entries ("टैब बंद करो") won above; a
  // negated target ("auth tab mat band karo") is refused outright.
  const hindiSwitchTabMatch =
    text.match(
      /^(?:टैब|tab)\s+(.+?)\s+(?:पर\s+जाओ|par\s+jao|खोलो|kholo)$/,
    ) ||
    text.match(/^(.+?)\s+(?:टैब|tab)\s+(?:पर\s+जाओ|par\s+jao)$/);
  if (hindiSwitchTabMatch) {
    const target = parseTabTarget(hindiSwitchTabMatch[1]);
    if (target) {
      return { type: 'switchTab', ...target };
    }
    return { type: 'unknown', raw };
  }
  const hindiCloseTabMatch =
    text.match(
      /^(?:टैब|tab)\s+(.+?)\s+(?:बंद\s+करो|band\s+karo)$/,
    ) ||
    text.match(/^(.+?)\s+(?:टैब|tab)\s+(?:बंद\s+करो|band\s+karo)$/);
  if (hindiCloseTabMatch) {
    const target = parseTabTarget(hindiCloseTabMatch[1]);
    if (target) {
      return { type: 'closeTab', ...target };
    }
    return { type: 'unknown', raw };
  }
  // Parameterized Hindi bookmarks: named add / go to / delete, in
  // Devanagari and Roman spelling. These run before the open-by-name
  // patterns below, whose object-first form ("<name> खोलो") would
  // otherwise read "बुकमार्क login खोलो" as a file to open. Exact
  // table entries above ("बुकमार्क हटाओ", "bookmark hatao") still win.
  const hindiAddBookmarkMatch =
    text.match(
      /^(?:इस लाइन पर|यहाँ|यहां)?\s*बुकमार्क लगाओ नाम (.+)$/,
    ) ||
    text.match(/^(.+?) नाम का बुकमार्क लगाओ$/) ||
    text.match(/^(?:is line par|yahan)?\s*bookmark lagao naam (.+)$/) ||
    text.match(/^(.+?) naam ka bookmark lagao$/);
  if (hindiAddBookmarkMatch) {
    const name = hindiAddBookmarkMatch[1].replace(/^["']|["']$/g, '').trim();
    if (isUsableBookmarkName(name)) {
      return { type: 'addBookmark', name };
    }
  }
  const hindiGoBookmarkMatch =
    text.match(/^बुकमार्क (.+?) (?:पर जाओ|खोलो)$/) ||
    text.match(/^(.+?) बुकमार्क पर जाओ$/) ||
    text.match(/^bookmark (.+?) (?:par jao|kholo)$/) ||
    text.match(/^(.+?) bookmark par jao$/);
  if (hindiGoBookmarkMatch) {
    const name = hindiGoBookmarkMatch[1].replace(/^["']|["']$/g, '').trim();
    if (isUsableBookmarkName(name)) {
      return { type: 'goToBookmark', name };
    }
  }
  const hindiDeleteBookmarkMatch =
    text.match(/^बुकमार्क (.+?) हटाओ$/) ||
    text.match(/^(.+?) बुकमार्क हटाओ$/) ||
    text.match(/^bookmark (.+?) hatao$/) ||
    text.match(/^(.+?) bookmark hatao$/);
  if (hindiDeleteBookmarkMatch) {
    const name = hindiDeleteBookmarkMatch[1]
      .replace(/^["']|["']$/g, '')
      .trim();
    if (isUsableBookmarkName(name)) {
      return { type: 'deleteBookmark', name };
    }
  }
  const hindiNoteIntent = parseHindiNotesCommand(text, raw);
  if (hindiNoteIntent) {
    return hindiNoteIntent;
  }
  // Parameterized Hindi file explorer: list in a folder, create,
  // rename, delete by name (Devanagari and Roman). These run before
  // open-by-name below, whose object-first form ("<name> खोलो") must
  // never claim them, and a captured name carrying a negation
  // ("file auth mat hatao" = do NOT delete auth) is refused outright
  // via isPlaceholderArg — acting on it would do the opposite of
  // what was said. Create/rename targets are normalised from speech
  // ("notes dot md" -> "notes.md"); the handler still only proposes
  // the operation and waits for a spoken yes.
  const hindiListFolderMatch =
    text.match(
      /^(.+?)\s+(?:फ़ोल्डर|फोल्डर|folder)\s+(?:में|mein)\s+(?:फ़ाइलें|फाइलें|files|filein)\s+(?:दिखाओ|dikhao)$/,
    ) ||
    text.match(
      /^(.+?)\s+(?:फ़ोल्डर|फोल्डर|folder)\s+(?:की|ki)\s+(?:फ़ाइलें|फाइलें|files|filein)\s+(?:दिखाओ|dikhao)$/,
    );
  if (hindiListFolderMatch) {
    const folder = hindiListFolderMatch[1].trim();
    if (folder && !isPlaceholderArg(folder)) {
      return { type: 'listFiles', folder };
    }
  }
  const hindiCreateMatch =
    text.match(/^(?:नई\s+)?(?:फ़ाइल|फाइल)\s+बनाओ\s+(.+)$/) ||
    text.match(/^(.+?)\s+नाम\s+की\s+(?:फ़ाइल|फाइल)\s+बनाओ$/) ||
    text.match(/^(?:nayi\s+)?file\s+banao\s+(.+)$/) ||
    text.match(/^(.+?)\s+naam\s+ki\s+file\s+banao$/);
  if (hindiCreateMatch) {
    const rawName = hindiCreateMatch[1].trim();
    if (rawName && !isPlaceholderArg(rawName)) {
      return { type: 'createFile', name: normalizeSpokenFileName(rawName) };
    }
    return { type: 'unknown', raw };
  }
  const hindiRenameThisMatch =
    text.match(/^इस\s+(?:फ़ाइल|फाइल)\s+का\s+नाम\s+(.+?)\s+रखो$/) ||
    text.match(/^is\s+file\s+ka\s+naam\s+(.+?)\s+rakho$/);
  if (hindiRenameThisMatch) {
    const rawNew = hindiRenameThisMatch[1].trim();
    if (rawNew && !isPlaceholderArg(rawNew)) {
      return {
        type: 'renameFile',
        newName: normalizeSpokenFileName(rawNew),
      };
    }
    return { type: 'unknown', raw };
  }
  const hindiRenameMatch =
    text.match(
      /^(?:फ़ाइल|फाइल)\s+(.+?)\s+का\s+नाम\s+(.+?)\s+(?:रखो|करो)$/,
    ) ||
    text.match(/^(.+?)\s+(?:फ़ाइल|फाइल)\s+का\s+नाम\s+बदलकर\s+(.+?)\s+करो$/) ||
    text.match(/^file\s+(.+?)\s+ka\s+naam\s+(.+?)\s+(?:rakho|karo)$/) ||
    text.match(/^(.+?)\s+file\s+ka\s+naam\s+badal\s+kar\s+(.+?)\s+karo$/);
  if (hindiRenameMatch) {
    const name = hindiRenameMatch[1].trim();
    const rawNew = hindiRenameMatch[2].trim();
    if (
      name &&
      rawNew &&
      !isPlaceholderArg(name) &&
      !isPlaceholderArg(rawNew)
    ) {
      return {
        type: 'renameFile',
        name,
        newName: normalizeSpokenFileName(rawNew),
      };
    }
    return { type: 'unknown', raw };
  }
  const hindiDeleteMatch =
    text.match(/^(?:फ़ाइल|फाइल)\s+(.+?)\s+हटाओ$/) ||
    text.match(/^(.+?)\s+(?:फ़ाइल|फाइल)\s+हटाओ$/) ||
    text.match(/^file\s+(.+?)\s+hatao$/) ||
    text.match(/^(.+?)\s+file\s+hatao$/);
  if (hindiDeleteMatch) {
    const name = hindiDeleteMatch[1].trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'deleteFile', name };
    }
    return { type: 'unknown', raw };
  }
  // Parameterized Hindi terminal voice: run a command in the terminal
  // ("टर्मिनल में npm test चलाओ", "npm test terminal mein chalao",
  // "कमांड चलाओ git status") and kill a numbered/named terminal
  // ("टर्मिनल 2 बंद करो", "terminal do band karo"). The command itself
  // is kept verbatim; the handler classifies it before typing anything,
  // and a negation in the capture ("npm test mat chalao") is refused.
  const hindiRunTerminalMatch =
    text.match(/^(?:टर्मिनल\s+में|terminal\s+mein)\s+(.+?)\s+(?:चलाओ|chalao)$/) ||
    text.match(/^(.+?)\s+(?:टर्मिनल\s+में|terminal\s+mein)\s+(?:चलाओ|chalao)$/) ||
    text.match(/^(?:कमांड|command)\s+(?:चलाओ|chalao)\s+(.+)$/) ||
    text.match(/^(?:कमांड|command)\s+(.+?)\s+(?:चलाओ|chalao)$/);
  if (hindiRunTerminalMatch) {
    const command = hindiRunTerminalMatch[1].trim();
    if (command && !isPlaceholderArg(command)) {
      return { type: 'runTerminalCommand', command };
    }
    return { type: 'unknown', raw };
  }
  const hindiKillTerminalMatch =
    text.match(/^(?:टर्मिनल|terminal)\s+(.+?)\s+(?:बंद\s+करो|band\s+karo|मारो|kill\s+karo)$/);
  if (hindiKillTerminalMatch) {
    const target = hindiKillTerminalMatch[1].trim();
    const index = parseNumber(target);
    if (index !== undefined && index >= 1) {
      return { type: 'killTerminal', index };
    }
    if (target && !isPlaceholderArg(target)) {
      return { type: 'killTerminal', name: target };
    }
    return { type: 'unknown', raw };
  }
  const hindiTaskIntent = parseHindiTaskPhrase(text, raw);
  if (hindiTaskIntent) {
    return hindiTaskIntent;
  }
  // Parameterized Hindi test runner: tests in a named file
  // ("auth फ़ाइल में टेस्ट चलाओ", "file auth mein test chalao") and one
  // test by name ("login नाम का टेस्ट चलाओ", "test chalao naam
  // login"). Exact table entries ("इस फ़ाइल में टेस्ट चलाओ") won
  // above; a negation inside the capture ("auth file mein test mat
  // chalao" = do NOT run) is refused, never run.
  const hindiSingleTestMatch =
    text.match(/^(.+?)\s+नाम\s+का\s+टेस्ट\s+चलाओ$/) ||
    text.match(/^टेस्ट\s+चलाओ\s+नाम\s+(.+)$/) ||
    text.match(/^(.+?)\s+naam\s+ka\s+test\s+chalao$/) ||
    text.match(/^test\s+chalao\s+naam\s+(.+)$/);
  if (hindiSingleTestMatch) {
    const name = hindiSingleTestMatch[1]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'runSingleTest', name };
    }
    return { type: 'unknown', raw };
  }
  const hindiTestsInFileMatch =
    text.match(
      /^(?:फ़ाइल|फाइल|file)\s+(.+?)\s+(?:में|mein)\s+(?:टेस्ट|test)\s+(?:चलाओ|chalao)$/,
    ) ||
    text.match(
      /^(.+?)\s+(?:फ़ाइल|फाइल|file)\s+(?:में|mein)\s+(?:टेस्ट|test)\s+(?:चलाओ|chalao)$/,
    );
  if (hindiTestsInFileMatch) {
    const file = hindiTestsInFileMatch[1]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    if (file && !isPlaceholderArg(file)) {
      return { type: 'runTestsInFile', file };
    }
    return { type: 'unknown', raw };
  }
  // Parameterized Hindi: "फ़ाइल खोलो auth" / "खोलो auth" /
  // "file kholo auth" / "kholo auth" (open by name).
  const hindiOpenMatch =
    text.match(/^(?:फ़ाइल|फाइल|फ़ाईल)\s+(?:खोलो|खोल)\s+(.+)$/) ||
    text.match(/^खोलो\s+(.+)$/) ||
    text.match(/^file\s+(?:kholo|khol)\s+(.+)$/) ||
    text.match(/^(?:kholo|khol)\s+(.+)$/);
  if (hindiOpenMatch) {
    const name = hindiOpenMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'openFile', name };
    }
  }
  // Parameterized Hindi, object-first (natural Hindi word order):
  // "auth फ़ाइल खोलो" / "रीडमी फ़ाइल खोलो" / "auth खोलो" /
  // "फ़ाइल auth खोलो". The Roman spellings already worked this way;
  // Devanagari only had verb-first, so a Hindi speaker using normal
  // word order got "unknown". Exact table entries ("टर्मिनल खोलो")
  // were checked above and still win.
  const hindiOpenObjectMatch =
    text.match(/^(?:फ़ाइल|फाइल)\s+(.+?)\s+(?:खोलो|खोल)$/) ||
    text.match(/^(.+?)\s+(?:फ़ाइल|फाइल)\s+(?:खोलो|खोल)$/) ||
    text.match(/^(.+?)\s+(?:खोलो|खोल)$/);
  if (hindiOpenObjectMatch) {
    const name = hindiOpenObjectMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'openFile', name };
    }
  }
  // Parameterized Hindi: "लाइन ४२ पर जाओ" / "लाइन बयालीस पर जाओ" /
  // "जाओ लाइन ४२ पर" / "line 42 par jao" / "line bayalees par jao"
  // (go to a line). parseNumber handles Devanagari digits, Hindi number
  // words, and their Roman transliterations.
  const hindiLineMatch =
    text.match(/^(?:लाइन|पंक्ति|line|pankti)\s+(.+)$/) ||
    text.match(
      /^(?:जाओ|जाइए|jao|jaaiye|ja)\s+(?:लाइन|पंक्ति|line|pankti)\s+(.+)$/,
    );
  if (hindiLineMatch) {
    const numberText = hindiLineMatch[1]
      .replace(
        /\s*(?:पर\s+जाओ|पर\s+जाइए|पर\s+जाना|par\s+jao|par\s+jaaiye|par\s+jaana|जाओ|जाइए|jao|jaaiye|पर|par)$/,
        '',
      )
      .trim();
    const line = parseNumber(numberText);
    if (line !== undefined && line >= 1) {
      return { type: 'goToLine', line };
    }
  }
  // --- Romanised Hindi commands -------------------------------------------
  // Same intents, Latin spelling — this is what offline whisper outputs
  // ("read me file kholo", "line bayaalees par jao"). Exact-phrase
  // table first, then the parameterized forms.
  const romanHindiHit = ownValue(ROMAN_HINDI_COMMANDS, text);
  if (romanHindiHit) {
    return romanHindiHit;
  }
  // Parameterized Romanised Hindi, verb-first: "file kholo auth" /
  // "kholo auth" (open by name). "kolo" is the base model's spelling
  // of the same word ("Read me file kolo.").
  const romanOpenMatch =
    text.match(/^(?:file\s+)?(?:kholo|kolo)\s+(.+)$/) ||
    text.match(/^khol\s+(.+)$/);
  if (romanOpenMatch) {
    const name = romanOpenMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'openFile', name };
    }
  }
  // Parameterized Romanised Hindi, object-first (Hindi word order):
  // "readme file kholo" / "auth file kholo" (open by name). The
  // observed whisper output for "रीडमी फ़ाइल खोलो" is exactly this
  // shape ("read me file kholo", base model: "read me file kolo").
  const romanOpenObjectMatch = text.match(/^(.+?)\s+(?:file\s+)?(?:kholo|kolo)$/);
  if (romanOpenObjectMatch) {
    const name = romanOpenObjectMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'openFile', name };
    }
  }
  // Parameterized Romanised Hindi: "line bayaalees par jao" /
  // "line 42 par jao" / "jao line 42 par" (go to a line). parseNumber
  // handles digits and Romanised Hindi number words.
  const romanLineMatch =
    text.match(/^(?:line|pankti)\s+(.+)$/) ||
    text.match(/^(?:jao|jaaiye)\s+(?:line|pankti)\s+(.+)$/);
  if (romanLineMatch) {
    const numberText = romanLineMatch[1]
      .replace(/\s*(?:par\s+jao|par\s+jaaiye|par\s+jana|jao|jaaiye|par)$/, '')
      .trim();
    const line = parseNumber(numberText);
    if (line !== undefined && line >= 1) {
      return { type: 'goToLine', line };
    }
  }
  // Parameterized Hindi: "जाओ फंक्शन auth पर" / "jao function auth"
  // (go to a symbol).
  const hindiSymbolMatch =
    text.match(/^(?:जाओ|जाइए)\s+(फ़ंक्शन|फंक्शन|सिंबल|क्लास)\s+(.+?)(?:\s+पर)?$/) ||
    text.match(/^(?:jao|jaaiye|ja)\s+(function|symbol|class|method)\s+(.+?)(?:\s+par)?$/);
  if (hindiSymbolMatch) {
    const name = hindiSymbolMatch[2].replace(/^["']|["']$/g, '').trim();
    if (name) {
      const kindWord = hindiSymbolMatch[1];
      const kind =
        kindWord === 'क्लास' || kindWord === 'class'
          ? ('class' as const)
          : kindWord === 'सिंबल' || kindWord === 'symbol'
            ? undefined
            : ('function' as const);
      return kind ? { type: 'goToSymbol', name, kind } : { type: 'goToSymbol', name };
    }
  }
  // Parameterized Hindi, object-first: "login function par jao" /
  // "function login par jao" / "लॉगिन फंक्शन पर जाओ" (go to a symbol).
  const hindiSymbolObjectMatch =
    text.match(/^(.+?)\s+(function|class|method)\s+par\s+(?:jao|jaaiye)$/) ||
    text.match(/^(function|class|method)\s+(.+?)\s+par\s+(?:jao|jaaiye)$/);
  if (hindiSymbolObjectMatch) {
    const first = hindiSymbolObjectMatch[1];
    const kindFirst = /^(function|class|method)$/.test(first);
    const name = (kindFirst ? hindiSymbolObjectMatch[2] : first)
      .replace(/^["']|["']$/g, '')
      .trim();
    const kindWord = kindFirst ? first : hindiSymbolObjectMatch[2];
    if (name && !isPlaceholderArg(name)) {
      return {
        type: 'goToSymbol',
        name,
        kind: kindWord === 'class' ? ('class' as const) : ('function' as const),
      };
    }
  }
  const hindiSymbolObjectDevanagari = text.match(
    /^(.+?)\s+(फ़ंक्शन|फंक्शन|क्लास)\s+पर\s+(?:जाओ|जाइए)$/,
  );
  if (hindiSymbolObjectDevanagari) {
    const name = hindiSymbolObjectDevanagari[1]
      .replace(/^["']|["']$/g, '')
      .trim();
    if (name) {
      return {
        type: 'goToSymbol',
        name,
        kind:
          hindiSymbolObjectDevanagari[2] === 'क्लास'
            ? ('class' as const)
            : ('function' as const),
      };
    }
  }
  // Parameterized Hindi: "कमिट करो fix bug" / "commit karo fix bug"
  // (git commit with a message).
  const hindiCommitMatch =
    text.match(/^(?:कमिट|commit)\s+करो\s+(.+)$/) ||
    text.match(/^commit\s+karo\s+(.+)$/);
  if (hindiCommitMatch) {
    const message = hindiCommitMatch[1].replace(/^["']|["']$/g, '').trim();
    if (message) {
      return { type: 'gitCommit', message };
    }
  }
  // Parameterized Hindi: "ब्रांच बदलो main" / "branch badlo main" /
  // "चेकआउट main" / "checkout karo main" (git checkout).
  const hindiCheckoutMatch =
    text.match(/^(?:ब्रांच\s+बदलो|branch\s+badlo)\s+(.+?)(?:\s+(?:ब्रांच|branch))?$/) ||
    text.match(
      /^(?:चेकआउट|checkout)(?:\s+(?:करो|karo))?(?:\s+branch)?\s+(.+?)(?:\s+(?:ब्रांच|branch))?$/,
    );
  if (hindiCheckoutMatch) {
    const branch = hindiCheckoutMatch[1].replace(/^["']|["']$/g, '').trim();
    if (branch && !isPlaceholderArg(branch)) {
      return { type: 'gitCheckout', branch };
    }
  }
  // Parameterized Hindi: "पिछले ३ कमिट दिखाओ" / "aakhiri teen commit
  // dikhao" (last N commits; parseNumber handles Hindi digits/words).
  const hindiCommitsMatch =
    text.match(/^(?:पिछले|आखिरी|अंतिम)\s+(.+?)\s+कमिट(?:\s+(?:दिखाओ|बताओ|सुनाओ))?$/) ||
    text.match(/^(?:pichhle|aakhiri|antim)\s+(.+?)\s+commits?(?:\s+(?:dikhao|batao|sunao))?$/);
  if (hindiCommitsMatch) {
    const count = parseNumber(hindiCommitsMatch[1]);
    if (count !== undefined && count >= 1) {
      return { type: 'gitLastCommits', count };
    }
  }
  // Parameterized Hindi: "count की वैल्यू क्या है" / "count ki value
  // kya hai" (show a variable's value while debugging).
  const hindiValueMatch = text.match(
    /^(.+?)\s+(?:की\s+वैल्यू\s+क्या\s+है|ki\s+value\s+kya\s+hai)$/,
  );
  if (hindiValueMatch) {
    const name = hindiValueMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'debugValue', name };
    }
  }
  // Parameterized Hindi debugging: "लाइन 12 पर ब्रेकपॉइंट लगाओ" /
  // "line 12 par breakpoint hatao", "<expr> वॉच करो" / "<expr> watch
  // karo", "<expr> को वॉच से हटाओ" / "<expr> ko watch se hatao".
  const hindiBreakpointLineMatch =
    text.match(/^(?:लाइन|line)\s+(.+?)\s+(?:पर|par)\s+(?:ब्रेकपॉइंट|breakpoint)\s+(लगाओ|हटाओ|lagao|hatao)$/) ||
    text.match(/^(?:ब्रेकपॉइंट|breakpoint)\s+(?:लाइन|line)\s+(.+?)\s+(?:पर\s+)?(लगाओ|हटाओ|lagao|hatao)$/);
  if (hindiBreakpointLineMatch) {
    const line = parseNumber(hindiBreakpointLineMatch[1]);
    if (line !== undefined && line >= 1) {
      return hindiBreakpointLineMatch[2] === 'लगाओ' ||
        hindiBreakpointLineMatch[2] === 'lagao'
        ? { type: 'setBreakpointAtLine', line }
        : { type: 'removeBreakpointAtLine', line };
    }
    return { type: 'unknown', raw };
  }
  const hindiWatchRemoveMatch = text.match(
    /^(.+?)\s+(?:को\s+वॉच\s+से\s+हटाओ|ko\s+watch\s+se\s+hatao)$/,
  );
  if (hindiWatchRemoveMatch) {
    const target = hindiWatchRemoveMatch[1].trim();
    if (target && !isPlaceholderArg(target)) {
      return { type: 'removeWatch', target };
    }
    return { type: 'unknown', raw };
  }
  const hindiWatchMatch = text.match(/^(.+?)\s+(?:वॉच\s+करो|watch\s+karo)$/);
  if (hindiWatchMatch) {
    const expression = hindiWatchMatch[1].trim();
    if (expression && !isPlaceholderArg(expression)) {
      return { type: 'addWatch', expression };
    }
    return { type: 'unknown', raw };
  }
  // Parameterized Hindi voice search. Scope words may lead or trail
  // the query ("इस फ़ाइल में login ढूंढो", "login is file mein
  // dhoondho", "poore project mein login dhoondho"); a negation
  // inside the captured query is refused, never searched/replaced.
  const hindiScopeOf = (raw: string): 'file' | 'workspace' | undefined =>
    /(?:इस\s+(?:फ़ाइल|फाइल)\s+में|is\s+file\s+mein)/.test(raw)
      ? 'file'
      : /(?:पूरे\s+प्रोजेक्ट\s+में|वर्कस्पेस\s+में|poore\s+project\s+mein|workspace\s+mein)/.test(
            raw,
          )
        ? 'workspace'
        : undefined;
  const stripHindiScope = (raw: string): string =>
    raw
      .replace(
        /(?:इस\s+(?:फ़ाइल|फाइल)\s+में|पूरे\s+प्रोजेक्ट\s+में|वर्कस्पेस\s+में|is\s+file\s+mein|poore\s+project\s+mein|workspace\s+mein)\s*/g,
        '',
      )
      .trim();
  const hindiCountMatch =
    text.match(/^(.+?)\s+(?:कितनी\s+बार\s+(?:है|आता\s+है|मिलता\s+है)|kitni\s+baar\s+(?:hai|aata\s+hai|milta\s+hai))$/) ||
    text.match(/^(?:कितने\s+मैच\s+हैं|kitne\s+match\s+hain)\s+(.+)$/);
  if (hindiCountMatch) {
    const scope = hindiScopeOf(hindiCountMatch[1]);
    const query = stripHindiScope(hindiCountMatch[1])
      .replace(/^["']|["']$/g, '')
      .trim();
    if (query && !isPlaceholderArg(query)) {
      return scope
        ? { type: 'countMatches', text: query, scope }
        : { type: 'countMatches', text: query };
    }
    return { type: 'unknown', raw };
  }
  // Parameterized Hindi refactor. Rename: "इसका नाम signin रखो" /
  // "login का नाम signin रखो" / "iska naam signin rakho" / "login ka
  // naam signin rakho" — previewed first by the handler, like the
  // English rename. The old name, when given, is checked against
  // the cursor exactly as in English.
  const hindiRenameSymbolMatch =
    text.match(/^(?:इसका|इसे)\s+नाम\s+(.+?)\s+रखो$/) ||
    text.match(/^(?:iska|ise)\s+naam\s+(.+?)\s+rakho$/);
  if (hindiRenameSymbolMatch) {
    const newName = hindiRenameSymbolMatch[1].replace(/^[\"']|[\"']$/g, '').trim();
    if (newName && !isPlaceholderArg(newName)) {
      return { type: 'renameSymbol', newName };
    }
    return { type: 'unknown', raw };
  }
  const hindiRenameOldSymbolMatch =
    text.match(/^(.+?)\s+का\s+नाम\s+(.+?)\s+रखो$/) ||
    text.match(/^(.+?)\s+ka\s+naam\s+(.+?)\s+rakho$/);
  if (hindiRenameOldSymbolMatch) {
    const expectedOldName = hindiRenameOldSymbolMatch[1].trim();
    const newName = hindiRenameOldSymbolMatch[2]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    if (
      expectedOldName &&
      newName &&
      !isPlaceholderArg(expectedOldName) &&
      !isPlaceholderArg(newName)
    ) {
      return { type: 'renameSymbol', newName, expectedOldName };
    }
    return { type: 'unknown', raw };
  }
  // Quick-fix choice: "क्विक फिक्स 2 लगाओ" / "दूसरा क्विक फिक्स
  // लगाओ" / "quick fix 2 lagao" / "dusra quick fix lagao". Choosing
  // only previews the fix; a yes still applies it.
  const hindiQuickFixOrdinalMatch =
    text.match(
      /^(पहला|पहली|दूसरा|दूसरी|तीसरा|तीसरी|चौथा|चौथी|आखिरी|pehla|pehli|dusra|dusri|doosra|teesra|teesri|chautha|chauthi|aakhiri)\s+(?:क्विक\s+फिक्स|quick\s+fix|फिक्स|fix)\s+(?:लगाओ|lagao)$/,
    );
  if (hindiQuickFixOrdinalMatch) {
    return { type: 'applyQuickFix', choice: hindiQuickFixOrdinalMatch[1] };
  }
  const hindiQuickFixMatch =
    text.match(/^(?:क्विक\s+फिक्स|quick\s+fix)\s+(.+?)\s+(?:लगाओ|lagao)$/);
  if (hindiQuickFixMatch) {
    const rawChoice = hindiQuickFixMatch[1].trim();
    const asNumber = parseNumber(rawChoice);
    return asNumber !== undefined
      ? { type: 'applyQuickFix', choice: asNumber }
      : { type: 'applyQuickFix', choice: rawChoice };
  }
  // "<from> को <to> से बदलो" / "<from> ko <to> se badlo" (replace,
  // previewed first by the handler). "…se mat badlo" (do NOT
  // replace) does not match the anchored verb and stays unknown.
  const hindiReplaceMatch =
    text.match(/^(.+?)\s+को\s+(.+?)\s+से\s+(?:बदलो|बदल\s+दो)$/) ||
    text.match(/^(.+?)\s+ko\s+(.+?)\s+se\s+(?:badlo|badal\s+do)$/);
  if (hindiReplaceMatch) {
    const scope = hindiScopeOf(text) ?? 'file';
    const from = stripHindiScope(hindiReplaceMatch[1])
      .replace(/^["']|["']$/g, '')
      .trim();
    const to = hindiReplaceMatch[2].replace(/^["']|["']$/g, '').trim();
    if (from && to && !isPlaceholderArg(from) && !isPlaceholderArg(to)) {
      return { type: 'replace', from, to, scope };
    }
    return { type: 'unknown', raw };
  }
  const hindiScopedFindMatch = text.match(
    /^(.+?)\s+(?:ढूंढो|खोजो|dhoondho|khojo)$/,
  );
  const hindiFindScope = hindiScopeOf(text);
  if (hindiScopedFindMatch && hindiFindScope) {
    const query = stripHindiScope(hindiScopedFindMatch[1])
      .replace(/^["']|["']$/g, '')
      .trim();
    if (query && !isPlaceholderArg(query)) {
      return { type: 'findAll', text: query, scope: hindiFindScope };
    }
    return { type: 'unknown', raw };
  }
  // Parameterized Hindi: "auth ढूंढो" / "auth dhoondho" (find in the
  // workspace, like English "find all auth").
  const hindiFindMatch = text.match(/^(.+?)\s+(?:ढूंढो|खोजो|dhoondho|khojo)$/);
  if (hindiFindMatch) {
    const query = hindiFindMatch[1].trim();
    if (query && !isPlaceholderArg(query)) {
      return { type: 'findAll', text: query, scope: 'workspace' };
    }
  }
  // Parameterized Hindi: "अगली पाँच लाइनें चुनो" / "agli 5 lines chuno"
  // (select the next/previous N lines; "अगली लाइन चुनो" is one line).
  const hindiSelectMatch = text.match(
    /^(अगली|agli|पिछली|pichhli)\s+(.+?)\s+(?:लाइनें|लाइन|linein|lines?)\s+(?:चुनो|chuno)$/,
  );
  if (hindiSelectMatch) {
    const count = parseNumber(hindiSelectMatch[2]);
    if (count !== undefined && count >= 1) {
      return {
        type: 'selectLines',
        direction:
          hindiSelectMatch[1] === 'अगली' || hindiSelectMatch[1] === 'agli'
            ? 'next'
            : 'previous',
        count,
      };
    }
  }
  const hindiSelectOneMatch = text.match(
    /^(अगली|agli|पिछली|pichhli)\s+(?:लाइन|line)\s+(?:चुनो|chuno)$/,
  );
  if (hindiSelectOneMatch) {
    return {
      type: 'selectLines',
      direction:
        hindiSelectOneMatch[1] === 'अगली' ||
        hindiSelectOneMatch[1] === 'agli'
          ? 'next'
          : 'previous',
      count: 1,
    };
  }
  // --- Debugging ---------------------------------------------------------
  // "stop debugging" must be checked before the generic "stop" handling
  // below would swallow it — it does not, but keep the family together.
  if (
    text === 'stop debugging' ||
    text === 'stop debug' ||
    text === 'stop the debugger'
  ) {
    return { type: 'stopDebugging' };
  }
  if (
    text === 'start debugging' ||
    text === 'start debug' ||
    text === 'debug' ||
    text === 'debug this' ||
    text === 'debug this file' ||
    text === 'run and debug'
  ) {
    return { type: 'startDebugging' };
  }
  // Expanded debugging — line-targeted breakpoints first, so "set
  // breakpoint on line 12" is never read as the cursor-line form, and
  // remove-all before the single remove.
  const breakpointLineMatch = text.match(
    /^(?:set|add|remove|clear|delete)(?: a)? breakpoint (?:on|at) line (.+)$/,
  );
  if (breakpointLineMatch) {
    const line = parseNumber(breakpointLineMatch[1]);
    if (line !== undefined && line >= 1) {
      return /^(?:remove|clear|delete)/.test(text)
        ? { type: 'removeBreakpointAtLine', line }
        : { type: 'setBreakpointAtLine', line };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'remove all breakpoints' ||
    text === 'clear all breakpoints' ||
    text === 'delete all breakpoints' ||
    text === 'remove every breakpoint'
  ) {
    return { type: 'removeAllBreakpoints' };
  }
  if (
    text === 'toggle breakpoint' ||
    text === 'toggle the breakpoint' ||
    text === 'toggle breakpoint here' ||
    text === 'toggle breakpoint on this line'
  ) {
    return { type: 'toggleBreakpoint' };
  }
  if (
    text === 'enable breakpoint' ||
    text === 'enable the breakpoint' ||
    text === 'enable breakpoint on this line'
  ) {
    return { type: 'enableBreakpoint' };
  }
  if (
    text === 'disable breakpoint' ||
    text === 'disable the breakpoint' ||
    text === 'disable breakpoint on this line'
  ) {
    return { type: 'disableBreakpoint' };
  }
  if (
    text === 'pause debugging' ||
    text === 'pause execution' ||
    text === 'pause the program' ||
    text === 'pause debug'
  ) {
    return { type: 'debugPause' };
  }
  if (
    text === 'restart debugging' ||
    text === 'restart debug' ||
    text === 'restart the debugger'
  ) {
    return { type: 'debugRestart' };
  }
  if (
    text === 'call stack' ||
    text === 'show call stack' ||
    text === 'show the call stack' ||
    text === 'read the call stack' ||
    text === 'list call stack' ||
    text === 'where am i paused' ||
    text === 'where is it paused'
  ) {
    return { type: 'debugCallStack' };
  }
  if (
    text === 'list variables' ||
    text === 'show variables' ||
    text === 'read variables' ||
    text === 'read the variables' ||
    text === 'local variables' ||
    text === 'show local variables' ||
    text === 'what are the variables'
  ) {
    return { type: 'debugVariables' };
  }
  if (
    text === 'watch list' ||
    text === 'list watch' ||
    text === 'list watches' ||
    text === 'show watch list' ||
    text === 'read my watch list' ||
    text === 'read the watch list' ||
    text === 'what am i watching'
  ) {
    return { type: 'listWatch' };
  }
  if (
    text === 'clear watch list' ||
    text === 'clear my watch list' ||
    text === 'remove all watches'
  ) {
    return { type: 'clearWatch' };
  }
  const watchRemoveMatch = text.match(
    /^(?:remove|delete) watch(?: expression)? (.+)$/,
  ) ?? text.match(/^stop watching (.+)$/);
  if (watchRemoveMatch) {
    const target = watchRemoveMatch[1].replace(/^[\"']|[\"']$/g, '').trim();
    if (target && !isPlaceholderArg(target)) {
      return { type: 'removeWatch', target };
    }
    return { type: 'unknown', raw };
  }
  const watchAddMatch =
    text.match(/^watch (.+)$/) ??
    text.match(/^add watch(?: expression)? (.+)$/) ??
    text.match(/^add (.+) to (?:my |the )?watch list$/);
  if (watchAddMatch) {
    const expression = watchAddMatch[1]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    if (expression && !isPlaceholderArg(expression)) {
      return { type: 'addWatch', expression };
    }
    return { type: 'unknown', raw };
  }
  if (
    /^(?:set|add)(?: a)? breakpoint(?: (?:on|at) this line| here| on this line)?$/.test(
      text,
    ) ||
    text === 'breakpoint here'
  ) {
    return { type: 'setBreakpoint' };
  }
  if (
    /^(?:remove|clear|delete)(?: a)? breakpoint(?: here| on this line)?$/.test(
      text,
    )
  ) {
    return { type: 'removeBreakpoint' };
  }
  if (
    text === 'list breakpoints' ||
    text === 'list all breakpoints' ||
    text === 'show breakpoints' ||
    text === 'show all breakpoints' ||
    text === 'what breakpoints' ||
    text === 'what breakpoints are set'
  ) {
    return { type: 'listBreakpoints' };
  }
  // Conditional breakpoints — checked before the plain "set breakpoint"
  // patterns so "when …" is not swallowed by them.
  const conditionalMatch =
    text.match(/^(?:set a )?breakpoint (?:here )?when (.+)$/) ??
    text.match(/^set a conditional breakpoint when (.+)$/) ??
    text.match(/^(?:break|stop)(?: here)? (?:only )?when (.+)$/);
  if (conditionalMatch) {
    const condition = parseCondition(conditionalMatch[1]);
    if (condition) {
      return { type: 'setConditionalBreakpoint', condition };
    }
  }
  if (
    text === 'list conditional breakpoints' ||
    text === 'list all conditional breakpoints' ||
    text === 'show conditional breakpoints' ||
    text === 'show all conditional breakpoints' ||
    text === 'what conditional breakpoints' ||
    text === 'what conditional breakpoints are set'
  ) {
    return { type: 'listConditionalBreakpoints' };
  }
  if (
    text === 'remove condition' ||
    text === 'remove the condition' ||
    text === 'remove breakpoint condition' ||
    text === 'remove the breakpoint condition' ||
    text === 'clear condition' ||
    text === 'clear the condition'
  ) {
    return { type: 'removeBreakpointCondition' };
  }
  if (text === 'step over' || text === 'step over line') {
    return { type: 'debugStep', step: 'over' };
  }
  if (text === 'step into' || text === 'step into function') {
    return { type: 'debugStep', step: 'into' };
  }
  if (text === 'step out' || text === 'step out of function') {
    return { type: 'debugStep', step: 'out' };
  }
  if (
    text === 'continue' ||
    text === 'continue debugging' ||
    text === 'resume' ||
    text === 'resume debugging' ||
    text === 'continue execution'
  ) {
    return { type: 'debugContinue' };
  }
  const valueMatch = text.match(
    /^(?:what is|what's|show)(?: the)? value of (.+)$/,
  );
  if (valueMatch) {
    const name = valueMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'debugValue', name };
    }
  }
  const evalMatch = text.match(/^(?:evaluate|inspect)\s+(.+)$/);
  if (evalMatch) {
    const name = evalMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name) {
      return { type: 'debugValue', name };
    }
  }

  // --- Session control -------------------------------------------------
  // "stop speaking" silences readback/announcements but keeps
  // listening, so the next command can follow immediately. Bare
  // "stop" stays stop-listening (the long-standing meaning while a
  // listening session is open); push-to-talk is the other way to
  // cut speech off — starting to listen cancels it (extension.ts).
  if (
    text === 'stop speaking' ||
    text === 'stop talking' ||
    text === 'stop reading' ||
    text === 'stop speech' ||
    text === 'cancel speech' ||
    text === 'stop the voice' ||
    text === 'be quiet' ||
    text === 'quiet' ||
    text === 'shut up' ||
    text === 'silence'
  ) {
    return { type: 'stopSpeaking' };
  }
  if (text === 'stop listening' || text === 'stop') {
    return { type: 'stopListening' };
  }
  if (
    text === 'stop translating' ||
    text === 'stop translation' ||
    text === 'end translation'
  ) {
    return { type: 'stopTranslation' };
  }
  if (
    text === 'translate' ||
    text === 'start translating' ||
    text === 'start translation' ||
    text === 'translate this'
  ) {
    return { type: 'startTranslation' };
  }
  // "translate to hindi" / "start translating to spanish": the S2S session
  // uses this pair (source = STT language, target = requested). An
  // unrecognised language still starts translation with the configured
  // default target instead of failing the command.
  const translateToMatch = text.match(
    /^(?:start translating to|translate to|translate this to|start translation to)\s+(.+)$/,
  );
  if (translateToMatch) {
    const targetLanguage = resolveLanguageName(translateToMatch[1]);
    return targetLanguage
      ? { type: 'startTranslation', targetLanguage }
      : { type: 'startTranslation' };
  }

  // --- Voice clone setup -------------------------------------------------
  if (
    text === 'clone my voice' ||
    text === 'clone voice' ||
    text === 'set up my voice' ||
    text === 'setup my voice' ||
    text === 'use my voice'
  ) {
    return { type: 'cloneVoice' };
  }

  // --- File explorer: list / recent / create / rename / delete -------
  // Placed before rename-symbol ("rename file auth to login" is a
  // file, not a symbol), the app builder ("create a file …" is not a
  // template) and open-by-name ("open recent file" is not a file
  // called "recent file"). Create/rename/delete only PROPOSE in the
  // handler — nothing on disk changes until a spoken yes confirms
  // the exact path read back (see fileExplorerHandlers.ts).
  if (
    text === 'list files' ||
    text === 'show files' ||
    text === 'list all files' ||
    text === 'what files are here' ||
    text === 'what files are in this project' ||
    text === 'what files are in the project' ||
    text === 'what files are in this workspace' ||
    text === 'files in this project' ||
    text === "what's in this project" ||
    text === 'what is in this project'
  ) {
    return { type: 'listFiles' };
  }
  if (
    text === 'list files here' ||
    text === 'show files here' ||
    text === "what's in this folder" ||
    text === 'what is in this folder' ||
    text === 'list this folder'
  ) {
    return { type: 'listFiles', here: true };
  }
  if (
    text === 'list folders' ||
    text === 'show folders' ||
    text === 'list directories' ||
    text === 'show directories' ||
    text === 'what folders are here' ||
    text === 'what folders are in this project'
  ) {
    return { type: 'listFolders' };
  }
  const listInFolderMatch = text.match(
    /^(?:list|show)\s+(files|folders|directories)\s+in\s+(?:the\s+)?(.+?)(?:\s+(?:folder|directory))?$/,
  );
  if (listInFolderMatch) {
    const folder = listInFolderMatch[2].trim();
    if (folder && folder !== 'this project' && folder !== 'the project') {
      return listInFolderMatch[1] === 'files'
        ? { type: 'listFiles', folder }
        : { type: 'listFolders', folder };
    }
    return listInFolderMatch[1] === 'files'
      ? { type: 'listFiles' }
      : { type: 'listFolders' };
  }
  if (
    text === 'recent files' ||
    text === 'list recent files' ||
    text === 'show recent files' ||
    text === 'my recent files' ||
    text === 'what files did i open recently' ||
    text === 'which files did i open recently' ||
    text === 'recently opened files'
  ) {
    return { type: 'recentFiles' };
  }
  if (
    text === 'open recent file' ||
    text === 'open the recent file' ||
    text === 'open most recent file' ||
    text === 'open the most recent file' ||
    text === 'open last file' ||
    text === 'open the last file' ||
    text === 'open previous file' ||
    text === 'open the previous file'
  ) {
    return { type: 'openRecentFile' };
  }
  if (
    text === 'confirm file operation' ||
    text === 'confirm create' ||
    text === 'confirm delete' ||
    text === 'confirm rename' ||
    text === 'yes create it' ||
    text === 'yes delete it' ||
    text === 'yes rename it'
  ) {
    return { type: 'confirmFileOperation' };
  }
  if (
    text === 'cancel file operation' ||
    text === 'cancel create' ||
    text === 'cancel delete' ||
    text === 'cancel rename' ||
    text === "don't delete it" ||
    text === 'do not delete it'
  ) {
    return { type: 'cancelFileOperation' };
  }
  if (text === 'create file' || text === 'new file' || text === 'create a file') {
    return { type: 'createFile', name: '' };
  }
  const createFileMatch =
    text.match(
      /^(?:create|make|add)\s+(?:a\s+)?(?:new\s+)?file\s+(?:called\s+|named\s+)?(.+)$/,
    ) || text.match(/^new\s+file\s+(.+)$/);
  if (createFileMatch) {
    const rawName = createFileMatch[1].trim();
    if (rawName && !isPlaceholderArg(rawName)) {
      return { type: 'createFile', name: normalizeSpokenFileName(rawName) };
    }
    return { type: 'unknown', raw };
  }
  const renameThisFileMatch = text.match(
    /^rename\s+(?:this|the\s+current|current)\s+file\s+to\s+(.+)$/,
  );
  if (renameThisFileMatch) {
    const rawNew = renameThisFileMatch[1].trim();
    if (rawNew && !isPlaceholderArg(rawNew)) {
      return { type: 'renameFile', newName: normalizeSpokenFileName(rawNew) };
    }
    return { type: 'unknown', raw };
  }
  const renameFileMatch =
    text.match(/^rename\s+(?:the\s+)?file\s+(.+?)\s+to\s+(.+)$/) ||
    text.match(/^rename\s+(.+?)\s+file\s+to\s+(.+)$/);
  if (renameFileMatch) {
    const name = renameFileMatch[1].trim();
    const rawNew = renameFileMatch[2].trim();
    if (name && rawNew && !isPlaceholderArg(name) && !isPlaceholderArg(rawNew)) {
      return {
        type: 'renameFile',
        name,
        newName: normalizeSpokenFileName(rawNew),
      };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'delete this file' ||
    text === 'remove this file' ||
    text === 'delete the current file' ||
    text === 'delete file' ||
    text === 'remove file'
  ) {
    return { type: 'deleteFile' };
  }
  const deleteFolderMatch = text.match(
    /^(?:delete|remove)\s+(?:the\s+)?(?:folder|directory)\s+(.+)$/,
  );
  if (deleteFolderMatch) {
    const name = deleteFolderMatch[1].trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'deleteFile', name, folder: true };
    }
    return { type: 'unknown', raw };
  }
  const deleteFileMatch =
    text.match(/^(?:delete|remove|trash)\s+(?:the\s+)?file\s+(.+)$/) ||
    text.match(/^(?:delete|remove|trash)\s+(.+?)\s+file$/);
  if (deleteFileMatch) {
    const name = deleteFileMatch[1].trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'deleteFile', name };
    }
    return { type: 'unknown', raw };
  }

  // --- Editing: rename / extract / find / replace / select -------------
  // Placed before the codegen check: "rename this to x" and "select the
  // next 5 lines" never match a code pattern, but keeping the family
  // together makes the ordering explicit. Snippets live just before the
  // dictate branch below, because "insert …" would otherwise be
  // dictated verbatim.
  const renameMatch = text.match(
    /^rename\s+(?:this|it|the\s+symbol|symbol)?\s*to\s+(.+)$/,
  );
  if (renameMatch) {
    const newName = renameMatch[1].replace(/^["']|["']$/g, '').trim();
    if (newName) {
      return { type: 'renameSymbol', newName };
    }
  }
  // "rename login to signin": the handler checks the cursor is really
  // on the old name before renaming anything.
  const renameOldMatch = text.match(/^rename\s+(.+?)\s+to\s+(.+)$/);
  if (renameOldMatch) {
    const newName = renameOldMatch[2].replace(/^["']|["']$/g, '').trim();
    const expectedOldName = renameOldMatch[1].trim();
    if (newName && expectedOldName) {
      return { type: 'renameSymbol', newName, expectedOldName };
    }
  }
  const extractMatch = text.match(
    /^extract(?:\s+(?:this|the\s+selection|selection))?(?:\s+into(?:\s+a)?)?\s+function(?:\s+called\s+(.+))?$/,
  );
  if (extractMatch) {
    const name = extractMatch[1]?.replace(/^["']|["']$/g, '').trim();
    return name
      ? { type: 'extractFunction', name }
      : { type: 'extractFunction' };
  }
  // Rename preview answer in full. "confirm rename" / "cancel
  // rename" already mean the file-operation answer when nothing is
  // pending (above), so they only mean the symbol rename while its
  // preview is pending — which the pending block handles first.
  if (text === 'yes rename' || text === 'do the rename') {
    return { type: 'confirmRename' };
  }
  if (text === "don't rename" || text === 'do not rename') {
    return { type: 'cancelRename' };
  }
  // Format: selection wording first, so "format the selection" is
  // never swallowed by the document phrases. Bare "format" is the
  // document (Shift+Alt+F's meaning); a selection must be named.
  if (
    text === 'format selection' ||
    text === 'format the selection' ||
    text === 'format selected code' ||
    text === 'format the selected code' ||
    text === 'format this selection' ||
    text === 'prettify the selection' ||
    text === 'prettify selection'
  ) {
    return { type: 'formatSelection' };
  }
  if (
    text === 'format' ||
    text === 'format document' ||
    text === 'format the document' ||
    text === 'format this document' ||
    text === 'format file' ||
    text === 'format the file' ||
    text === 'format this file' ||
    text === 'format code' ||
    text === 'format the code' ||
    text === 'format this code' ||
    text === 'prettify this file' ||
    text === 'prettify the file' ||
    text === 'fix the formatting' ||
    text === 'fix formatting'
  ) {
    return { type: 'formatDocument' };
  }
  if (
    text === 'organize imports' ||
    text === 'organise imports' ||
    text === 'organize the imports' ||
    text === 'organise the imports' ||
    text === 'sort imports' ||
    text === 'sort the imports' ||
    text === 'clean up imports' ||
    text === 'clean up the imports' ||
    text === 'remove unused imports' ||
    text === 'fix imports' ||
    text === 'fix the imports'
  ) {
    return { type: 'organizeImports' };
  }
  if (
    text === 'list quick fixes' ||
    text === 'show quick fixes' ||
    text === 'quick fixes' ||
    text === 'what quick fixes are there' ||
    text === 'what quick fixes are available' ||
    text === 'what fixes are available here' ||
    text === 'list fixes for this error'
  ) {
    return { type: 'listQuickFixes' };
  }
  // "apply the first quick fix" / "apply quick fix 2" / "apply quick
  // fix add missing import": the choice is a number when it parses
  // as one whole, an ordinal or title words otherwise (the handler
  // resolves it against the actual list and refuses ambiguity).
  const applyQuickFixOrdinal = text.match(
    /^(?:apply|use)\s+(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last)\s+quick\s+fix$/,
  );
  if (applyQuickFixOrdinal) {
    return { type: 'applyQuickFix', choice: applyQuickFixOrdinal[1] };
  }
  const applyQuickFixMatch = text.match(
    /^(?:apply|use)\s+(?:the\s+)?quick\s+fix(?:\s+(?:number\s+)?(.+))?$/,
  );
  if (applyQuickFixMatch) {
    const rawChoice = applyQuickFixMatch[1]?.trim();
    if (!rawChoice) {
      return { type: 'applyQuickFix' };
    }
    const asNumber = parseNumber(rawChoice);
    return asNumber !== undefined
      ? { type: 'applyQuickFix', choice: asNumber }
      : { type: 'applyQuickFix', choice: rawChoice };
  }
  if (
    text === 'confirm quick fix' ||
    text === 'confirm the quick fix'
  ) {
    return { type: 'confirmQuickFix' };
  }
  if (
    text === 'cancel quick fix' ||
    text === 'cancel the quick fix' ||
    text === "don't apply the quick fix" ||
    text === 'do not apply the quick fix'
  ) {
    return { type: 'cancelQuickFix' };
  }
  if (
    text === 'confirm replace' ||
    text === 'confirm the replace' ||
    text === 'yes replace' ||
    text === 'do the replace'
  ) {
    return { type: 'confirmReplace' };
  }
  if (
    text === 'cancel replace' ||
    text === 'cancel the replace' ||
    text === "don't replace" ||
    text === 'do not replace'
  ) {
    return { type: 'cancelReplace' };
  }
  // --- App-builder overwrite confirm -------------------------------------
  // Deliberately NOT bare "yes" / "no": those would be ambiguous next to
  // the replace confirm above. The builder asks for "yes, replace it" /
  // "no, keep it", so only those wordings confirm or cancel it.
  if (
    text === 'yes replace it' ||
    text === 'yes, replace it' ||
    text === 'replace it' ||
    text === 'yes replace them' ||
    text === 'yes, replace them' ||
    text === 'replace them' ||
    text === 'do replace it' ||
    text === 'go ahead and replace it'
  ) {
    return { type: 'confirmAppBuild' };
  }
  if (
    text === 'no keep it' ||
    text === 'no, keep it' ||
    text === 'keep it' ||
    text === 'no keep them' ||
    text === 'no, keep them' ||
    text === 'keep them' ||
    text === "don't replace it" ||
    text === 'do not replace it' ||
    text === "don't replace them" ||
    text === 'do not replace them' ||
    text === 'cancel the build' ||
    text === 'cancel building'
  ) {
    return { type: 'cancelAppBuild' };
  }
  // --- Voice search: walk matches, count them, find, replace ---------
  // "next match" walks the remembered search (find / count set it);
  // the handler re-scans, so edits between steps cannot strand it.
  if (
    text === 'next match' ||
    text === 'go to next match' ||
    text === 'go to the next match' ||
    text === 'next occurrence' ||
    text === 'find next' ||
    text === 'find next match'
  ) {
    return { type: 'nextMatch' };
  }
  if (
    text === 'previous match' ||
    text === 'prev match' ||
    text === 'go to previous match' ||
    text === 'go to the previous match' ||
    text === 'previous occurrence' ||
    text === 'find previous' ||
    text === 'find previous match'
  ) {
    return { type: 'prevMatch' };
  }
  if (text === 'first match' || text === 'go to first match') {
    return { type: 'firstMatch' };
  }
  if (text === 'last match' || text === 'go to last match') {
    return { type: 'lastMatch' };
  }
  // "how many matches" counts the remembered search; with a query
  // ("how many matches for login in this file", "how many times
  // does login appear") it counts that and remembers it, so
  // "next match" walks what was just counted.
  if (
    text === 'how many matches' ||
    text === 'count matches' ||
    text === 'how many matches are there' ||
    text === 'count the matches'
  ) {
    return { type: 'countMatches' };
  }
  const countMatch =
    text.match(
      /^(?:how many matches(?: for| of)?|count matches(?: for| of)?|how many times does)\s+(.+?)(?:\s+appear)?(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:the\s+|this\s+)?file|\s+everywhere)?$/,
    );
  if (countMatch) {
    const query = countMatch[1].replace(/^["']|["']$/g, '').trim();
    if (query && !isPlaceholderArg(query)) {
      const scope = /\bin\s+(?:the\s+|this\s+)?file$/.test(text)
        ? ('file' as const)
        : /\bworkspace$/.test(text) || /\beverywhere$/.test(text)
          ? ('workspace' as const)
          : undefined;
      return scope
        ? { type: 'countMatches', text: query, scope }
        : { type: 'countMatches', text: query };
    }
  }
  // "find all X" searches the workspace unless a file is named (the
  // long-standing meaning); bare "find X" / "search for X" is the
  // editor's Ctrl+F — this file unless the workspace is named.
  const findAllMatch = text.match(
    /^find\s+all\s+(.+?)(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:the\s+|this\s+)?file|\s+everywhere)?$/,
  );
  if (findAllMatch) {
    const query = findAllMatch[1].replace(/^["']|["']$/g, '').trim();
    if (query === 'match' || query === 'matches') {
      return { type: 'countMatches' };
    }
    if (query && !isPlaceholderArg(query)) {
      const scope = /\bin\s+(?:the\s+|this\s+)?file$/.test(text)
        ? ('file' as const)
        : ('workspace' as const);
      return { type: 'findAll', text: query, scope };
    }
  }
  const findMatch = text.match(
    /^(?:find|search for|search)\s+(.+?)(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:the\s+|this\s+)?file|\s+everywhere)?$/,
  );
  if (findMatch) {
    const query = findMatch[1].replace(/^["']|["']$/g, '').trim();
    // "find all" alone is scaffolding, and "find function login" /
    // "find symbol x" are symbol jumps handled below — neither is a
    // text search for the words "all" or "function login".
    if (
      query &&
      query !== 'all' &&
      !/^(?:function|class|symbol|method)\s/.test(query) &&
      !isPlaceholderArg(query)
    ) {
      const scope =
        /\bworkspace$/.test(text) || /\beverywhere$/.test(text)
          ? ('workspace' as const)
          : ('file' as const);
      return { type: 'findAll', text: query, scope };
    }
  }
  // Replace always previews first (handler-side): this intent only
  // starts the preview, in this file unless the workspace is named.
  const replaceMatch = text.match(
    /^replace\s+(?:all\s+|every\s+)?(.+?)\s+with\s+(.+?)(?:\s+in\s+(?:the\s+)?workspace|\s+in\s+(?:the\s+|this\s+)?file|\s+everywhere)?$/,
  );
  if (replaceMatch) {
    const from = replaceMatch[1].replace(/^["']|["']$/g, '').trim();
    const to = replaceMatch[2].replace(/^["']|["']$/g, '').trim();
    if (from && to && !isPlaceholderArg(from)) {
      const scope =
        /\bworkspace$/.test(text) || /\beverywhere$/.test(text)
          ? ('workspace' as const)
          : ('file' as const);
      return { type: 'replace', from, to, scope };
    }
  }
  const selectLinesMatch = text.match(
    /^select\s+(?:the\s+)?(next|previous|prev)\s+(.+?)\s+lines?$/,
  );
  if (selectLinesMatch) {
    const count = parseNumber(selectLinesMatch[2]);
    if (count !== undefined && count >= 1) {
      return {
        type: 'selectLines',
        direction: selectLinesMatch[1] === 'next' ? 'next' : 'previous',
        count,
      };
    }
  }
  const selectLineMatch = text.match(
    /^select\s+(?:the\s+)?(next|previous|prev)\s+line$/,
  );
  if (selectLineMatch) {
    return {
      type: 'selectLines',
      direction: selectLineMatch[1] === 'next' ? 'next' : 'previous',
      count: 1,
    };
  }
  const selectOccurrencesMatch = text.match(
    /^select\s+all\s+occurrences\s+of\s+(.+)$/,
  );
  if (selectOccurrencesMatch) {
    const query = selectOccurrencesMatch[1].trim();
    if (query) {
      return { type: 'selectOccurrences', text: query };
    }
  }
  // --- Selection / line editing -------------------------------------------
  // Whole-line operations on the cursor line, or the selected lines
  // when there is a selection. Delete only PROPOSES here: the handler
  // reads the line back and a bare yes/no answers it (pending block
  // above), so a misheard "delete" never deletes on the first ask.
  // Exact phrases only, so "don't delete this line" and "delete this
  // file" can never land here. Bare "confirm delete" / "cancel
  // delete" stay with file operations when nothing is pending;
  // while a line delete waits, the pending block routes them here.
  if (
    text === 'select this line' ||
    text === 'select the current line' ||
    text === 'select current line' ||
    text === 'select this whole line' ||
    text === 'select the whole line' ||
    text === 'select line'
  ) {
    return { type: 'selectThisLine' };
  }
  if (
    text === 'select this function' ||
    text === 'select the function' ||
    text === 'select current function' ||
    text === 'select the current function' ||
    text === 'select the whole function' ||
    text === 'select function'
  ) {
    return { type: 'selectThisFunction' };
  }
  if (
    text === 'select this block' ||
    text === 'select the block' ||
    text === 'select current block' ||
    text === 'select the current block' ||
    text === 'select block'
  ) {
    return { type: 'selectThisBlock' };
  }
  if (
    text === 'delete this line' ||
    text === 'delete the line' ||
    text === 'delete line' ||
    text === 'delete current line' ||
    text === 'delete the current line' ||
    text === 'remove this line' ||
    text === 'remove the line' ||
    text === 'delete selected lines' ||
    text === 'delete the selected lines' ||
    text === 'delete the selection' ||
    text === 'delete selection'
  ) {
    return { type: 'deleteLine' };
  }
  if (
    text === 'confirm delete line' ||
    text === 'yes delete the line'
  ) {
    return { type: 'confirmDeleteLine' };
  }
  if (
    text === 'cancel delete line' ||
    text === "don't delete the line" ||
    text === 'do not delete the line'
  ) {
    return { type: 'cancelDeleteLine' };
  }
  if (
    text === 'duplicate this line' ||
    text === 'duplicate the line' ||
    text === 'duplicate line' ||
    text === 'duplicate current line' ||
    text === 'duplicate the current line' ||
    text === 'duplicate the selection' ||
    text === 'duplicate selected lines' ||
    text === 'duplicate the selected lines'
  ) {
    return { type: 'duplicateLine' };
  }
  const moveLineMatch = text.match(
    /^move\s+(?:this\s+line|the\s+line|line|current\s+line|the\s+current\s+line|the\s+selection|selection|selected\s+lines|the\s+selected\s+lines)\s+(up|down)$/,
  );
  if (moveLineMatch) {
    return {
      type: 'moveLine',
      direction: moveLineMatch[1] === 'up' ? 'up' : 'down',
    };
  }
  if (
    text === 'toggle comment' ||
    text === 'toggle the comment' ||
    text === 'comment out this line' ||
    text === 'comment out the line' ||
    text === 'comment out the selection' ||
    text === 'comment this line' ||
    text === 'comment the line' ||
    text === 'comment the selection' ||
    text === 'uncomment this line' ||
    text === 'uncomment the line' ||
    text === 'uncomment the selection'
  ) {
    return { type: 'toggleComment' };
  }
  if (
    text === 'indent this line' ||
    text === 'indent the line' ||
    text === 'indent line' ||
    text === 'indent' ||
    text === 'indent the selection' ||
    text === 'indent selected lines' ||
    text === 'indent the selected lines'
  ) {
    return { type: 'indentLines', direction: 'indent' };
  }
  if (
    text === 'outdent this line' ||
    text === 'outdent the line' ||
    text === 'outdent line' ||
    text === 'outdent' ||
    text === 'outdent the selection' ||
    text === 'unindent this line' ||
    text === 'unindent' ||
    text === 'dedent this line' ||
    text === 'dedent'
  ) {
    return { type: 'indentLines', direction: 'outdent' };
  }
  // --- User-defined voice commands (macros) ------------------------------
  // "teach me a command" starts the guided teach flow; "when I say X,
  // do Y" teaches in one utterance. Listing and forgetting are built-ins
  // too, so a taught phrase can never shadow them (see findMacroCollision).
  if (
    text === 'teach me a command' ||
    text === 'teach me' ||
    text === 'teach a command' ||
    text === 'teach a new command' ||
    text === 'teach me a new command'
  ) {
    return { type: 'teachCommand' };
  }
  const teachMacroMatch = text.match(
    /^(?:teach(?: me)?(?: a(?: new)? command)?[,:]?\s+)?when i say (.+?) do (.+)$/,
  );
  if (teachMacroMatch) {
    const phrase = teachMacroMatch[1].replace(/,$/, '').trim();
    const actionsText = teachMacroMatch[2].trim();
    if (phrase && actionsText) {
      return { type: 'teachMacro', phrase, actionsText };
    }
  }
  if (
    text === 'what are my commands' ||
    text === 'list my commands' ||
    text === 'show my commands' ||
    text === 'what commands do i have' ||
    text === 'what commands have i taught you' ||
    text === 'list my custom commands'
  ) {
    return { type: 'listMacros' };
  }
  const forgetMatch = text.match(
    /^(?:forget|delete|remove)(?: my)? command (.+)$/,
  );
  if (forgetMatch) {
    const phrase = forgetMatch[1].trim();
    if (phrase) {
      return { type: 'forgetMacro', phrase };
    }
  }

  // --- Settings sync (local file) -----------------------------------------
  // "export my settings" writes macros + voice settings to a versioned
  // JSON file; "import my settings" reads one back. Both are built-ins,
  // so a taught phrase can never shadow them (see findMacroCollision).
  if (
    text === 'export my settings' ||
    text === 'export settings' ||
    text === 'save my settings' ||
    text === 'save my settings to a file' ||
    text === 'export my commands and settings'
  ) {
    return { type: 'exportSettings' };
  }
  if (
    text === 'import my settings' ||
    text === 'import settings' ||
    text === 'load my settings' ||
    text === 'load my settings from a file' ||
    text === 'import my commands and settings'
  ) {
    return { type: 'importSettings' };
  }

  // --- Comments / TODOs / docstrings -------------------------------------
  // "Add a comment above this line saying …" is a comment on its own
  // line above the cursor; the older "add a comment saying …" (no
  // "above") still goes to code generation and lands at the cursor.
  // This block runs before code generation, whose comment pattern
  // would otherwise claim the "above" form too. A captured text that
  // is only the command's scaffolding ("add a comment above saying")
  // or carries a Hindi negation falls through to unknown.
  const commentAboveMatch =
    text.match(
      /^(?:add|insert|write|put)\s+(?:a\s+)?comment\s+above\s+(?:this\s+line\s+|the\s+line\s+|here\s+)?(?:saying\s+|that\s+says\s+)?(.+)$/,
    ) ||
    text.match(
      /^comment\s+above\s+(?:this\s+line\s+)?(?:saying\s+)?(.+)$/,
    ) ||
    text.match(
      /^(?:इस\s+लाइन\s+के\s+ऊपर|ऊपर)\s+(?:टिप्पणी|कमेंट)\s+जोड़ो\s+(.+)$/,
    ) ||
    text.match(/^(?:टिप्पणी|कमेंट)\s+जोड़ो\s+ऊपर\s+(.+)$/) ||
    text.match(
      /^(?:is\s+line\s+ke\s+upar|upar)\s+comment\s+jodo\s+(.+)$/,
    ) ||
    text.match(/^comment\s+jodo\s+upar\s+(.+)$/);
  if (commentAboveMatch) {
    const body = commentAboveMatch[1]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    if (
      body &&
      !['saying', 'this line', 'here', 'upar', 'ऊपर'].includes(body) &&
      !isPlaceholderArg(body)
    ) {
      return { type: 'addCommentAbove', text: body };
    }
    return { type: 'unknown', raw };
  }
  // TODO list first, so "todo list" is never read as adding a TODO
  // whose text is "list". No scope spoken means this file; the
  // workspace must be asked for, because it reads many files.
  const todoListMatch = text.match(
    /^(?:list|read|show|what are)(?:\s+my)?\s+todos?(?:\s+(?:in\s+(?:the\s+)?workspace|in\s+(?:the\s+)?project|everywhere|in\s+this\s+file|in\s+the\s+file|here))?$|^todo\s+list(?:\s+(?:in\s+(?:the\s+)?workspace|in\s+this\s+file))?$|^todos$/,
  );
  if (todoListMatch) {
    const workspace = /workspace|project|everywhere/.test(text);
    return { type: 'listTodos', scope: workspace ? 'workspace' : 'file' };
  }
  if (
    text === 'add a todo' ||
    text === 'add todo' ||
    text === 'create a todo' ||
    text === 'new todo'
  ) {
    return { type: 'addTodo' };
  }
  const addTodoMatch =
    text.match(
      /^(?:add|create|write|put|new)\s+(?:a\s+)?todo\b[:\s]+(?:saying\s+)?(.+)$/,
    ) ||
    text.match(/^टूडू\s+जोड़ो\s+(.+)$/) ||
    text.match(/^todo\s+jodo\s+(.+)$/);
  if (addTodoMatch) {
    const body = addTodoMatch[1].replace(/^[\"']|[\"']$/g, '').trim();
    if (body && body !== 'list' && !isPlaceholderArg(body)) {
      return { type: 'addTodo', text: body };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'add a docstring' ||
    text === 'add docstring' ||
    text === 'add a docstring for this function' ||
    text === 'add docstring for this function' ||
    text === 'add a docstring to this function' ||
    text === 'write a docstring for this function' ||
    text === 'generate a docstring' ||
    text === 'generate docstring' ||
    text === 'document this function' ||
    text === 'add documentation for this function' ||
    text === 'docstring this function'
  ) {
    return { type: 'addDocstring' };
  }

  // --- Tabs / editor windows ---------------------------------------------
  // List open tabs, switch by name or number, close (the handler
  // asks before discarding unsaved changes), split, and focus the
  // other group. Every switch/close form carries the word "tab":
  // bare "switch to auth" is a branch checkout and bare "open auth"
  // opens a file, and neither may be stolen. This block runs before
  // code generation and dictation so "type close tab" still
  // dictates. Hindi exact phrases are in the tables above; the
  // parameterized Hindi forms sit with the Hindi regexes.
  if (
    text === 'list open tabs' ||
    text === 'list tabs' ||
    text === 'show open tabs' ||
    text === 'show tabs' ||
    text === 'what tabs are open' ||
    text === 'which tabs are open' ||
    text === 'how many tabs are open' ||
    text === 'how many tabs' ||
    text === 'open tabs' ||
    text === 'list open files' ||
    text === 'show open files' ||
    text === 'what files are open' ||
    text === 'which files are open' ||
    text === 'how many files are open' ||
    text === 'open files'
  ) {
    return { type: 'listOpenTabs' };
  }
  if (
    text === 'next tab' ||
    text === 'go to next tab' ||
    text === 'go to the next tab' ||
    text === 'switch to next tab' ||
    text === 'switch to the next tab'
  ) {
    return { type: 'nextTab' };
  }
  if (
    text === 'previous tab' ||
    text === 'prev tab' ||
    text === 'go to previous tab' ||
    text === 'go to the previous tab' ||
    text === 'switch to previous tab' ||
    text === 'switch to the previous tab'
  ) {
    return { type: 'prevTab' };
  }
  if (
    text === 'confirm close tab' ||
    text === 'close without saving' ||
    text === 'discard and close' ||
    text === 'yes close the tab'
  ) {
    return { type: 'confirmCloseTab' };
  }
  if (
    text === 'cancel close tab' ||
    text === "don't close the tab" ||
    text === 'do not close the tab'
  ) {
    return { type: 'cancelCloseTab' };
  }
  if (
    text === 'close tab' ||
    text === 'close this tab' ||
    text === 'close the tab' ||
    text === 'close current tab' ||
    text === 'close the current tab'
  ) {
    return { type: 'closeTab' };
  }
  const switchTabMatch =
    text.match(
      /^(?:switch to|switch|go to|goto|jump to|focus|show)(?:\s+the)?\s+tab\s+(.+)$/,
    ) ||
    text.match(
      /^(?:switch to|switch|go to|goto|jump to|focus|show)\s+(?:the\s+)?(.+?)\s+tab$/,
    );
  if (switchTabMatch) {
    const target = parseTabTarget(switchTabMatch[1]);
    if (target) {
      return { type: 'switchTab', ...target };
    }
    return { type: 'unknown', raw };
  }
  const closeTabMatch =
    text.match(/^close(?:\s+the)?\s+tab\s+(.+)$/) ||
    text.match(/^close\s+(?:the\s+)?(.+?)\s+tab$/);
  if (closeTabMatch) {
    const target = parseTabTarget(closeTabMatch[1]);
    if (target) {
      return { type: 'closeTab', ...target };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'split editor' ||
    text === 'split the editor' ||
    text === 'split editor right' ||
    text === 'split the editor right' ||
    text === 'split right' ||
    text === 'split screen' ||
    text === 'split the screen' ||
    text === 'split this file' ||
    text === 'split window' ||
    text === 'split the window'
  ) {
    return { type: 'splitEditor', direction: 'right' };
  }
  if (
    text === 'split editor down' ||
    text === 'split the editor down' ||
    text === 'split down' ||
    text === 'split editor below' ||
    text === 'split below'
  ) {
    return { type: 'splitEditor', direction: 'down' };
  }
  if (
    text === 'focus the other editor group' ||
    text === 'focus other editor group' ||
    text === 'focus the other group' ||
    text === 'focus other group' ||
    text === 'focus next editor group' ||
    text === 'focus the next editor group' ||
    text === 'go to the other editor group' ||
    text === 'go to other editor group' ||
    text === 'go to the other window' ||
    text === 'go to other window' ||
    text === 'switch editor group' ||
    text === 'next editor group' ||
    text === 'focus the other split' ||
    text === 'go to the other split'
  ) {
    return { type: 'focusOtherGroup' };
  }

  // --- App builder ("build me a login page", "build a dashboard") -----
  // Must run BEFORE code generation: "make a login page" is a page, not
  // a code snippet. The verb is stripped and the rest must be an exact
  // template name, so "build the project" still means the build task and
  // "make a function called login" still reaches the code generator.
  const appBuildMatch = text.match(
    /^(?:build|create|make|generate)(?:\s+me)?(?:\s+(?:a|an|the))?\s+(.+)$/,
  );
  if (appBuildMatch) {
    const template = resolveSpokenTemplateName(appBuildMatch[1]);
    if (template) {
      return { type: 'buildApp', template };
    }
  }
  if (
    text === 'what did you just build' ||
    text === 'what did you build' ||
    text === 'what did you just make' ||
    text === 'what did you just create' ||
    text === 'what did you make' ||
    text === 'describe what you built' ||
    text === 'tell me what you built'
  ) {
    return { type: 'describeLastBuild' };
  }

  // --- Snippets ("insert a for loop", "insert an if statement", …) -----
  // Must run before code generation and the dictate branch; the exact
  // patterns live in snippetPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts).
  const snippetIntent = parseSnippetPhrase(text);
  if (snippetIntent) {
    return snippetIntent;
  }

  // --- Code generation ("make a function …", "log …", …) ------------------
  // Must run BEFORE the generic dictate branch below, or "dictate …"
  // is not the only risk: a bare code phrase has no dictate prefix, but
  // keeping this first makes the ordering explicit and protects the
  // "type …" / "insert …" dictate forms, which never match these
  // patterns. When codegen.ts cannot turn the request into code, the
  // handler falls back to dictating the request verbatim.
  if (isCodeGenRequest(text)) {
    return { type: 'generateCode', request: text };
  }

  // --- Dictation ("dictate …" / "type …" / "insert …") ------------------
  // Hindi/Roman prefixes first: "type karo hello" must dictate "hello",
  // not fall into English "type …" and dictate "karo hello".
  const dictateMatch =
    text.match(
      /^(?:लिखो|टाइप\s+करो|बोलकर\s+लिखो|बोलो|likho|type\s+karo|bolkar\s+likho|bolo)\s+(.+)$/,
    ) || text.match(/^(?:dictate|type|insert)\s+(.+)$/);
  if (dictateMatch) {
    return { type: 'dictate', text: dictateMatch[1].trim() };
  }

  // --- Terminal / panels (before "open …", so "open terminal" wins) -----
  if (
    text === 'open terminal' ||
    text === 'show terminal' ||
    text === 'go to terminal' ||
    text === 'toggle terminal'
  ) {
    return { type: 'showTerminal' };
  }
  // Terminal by voice: list, last output, kill (always confirmed by
  // the handler), and run a spoken command. "Run command …" keeps the
  // rest verbatim — the handler classifies it (denylist / destructive
  // confirm / safe) before typing anything into a shell. Reserved
  // objects ("run tests in the terminal") stay with the run/test
  // intents below instead of becoming a shell command called "tests".
  if (
    text === 'list terminals' ||
    text === 'show terminals' ||
    text === 'what terminals are open' ||
    text === 'which terminals are open' ||
    text === 'how many terminals are open' ||
    text === 'how many terminals'
  ) {
    return { type: 'listTerminals' };
  }
  if (
    text === 'read last terminal output' ||
    text === 'read the last terminal output' ||
    text === 'read last output' ||
    text === 'read the last output' ||
    text === 'last terminal output' ||
    text === 'what was the last output' ||
    text === 'what was the last terminal output'
  ) {
    return { type: 'readLastTerminalOutput' };
  }
  if (
    text === 'confirm terminal command' ||
    text === 'yes run it'
  ) {
    return { type: 'confirmTerminalCommand' };
  }
  if (
    text === 'cancel terminal command' ||
    text === "don't run it" ||
    text === 'do not run it'
  ) {
    return { type: 'cancelTerminalCommand' };
  }
  if (text === 'confirm kill terminal' || text === 'yes kill it') {
    return { type: 'confirmKillTerminal' };
  }
  if (
    text === 'cancel kill terminal' ||
    text === "don't kill it" ||
    text === 'do not kill it'
  ) {
    return { type: 'cancelKillTerminal' };
  }
  if (
    text === 'kill terminal' ||
    text === 'kill the terminal' ||
    text === 'close terminal' ||
    text === 'close the terminal'
  ) {
    return { type: 'killTerminal' };
  }
  const killNamedTerminalMatch =
    text.match(/^(?:kill|close)\s+(?:the\s+)?terminal\s+(?:named\s+|called\s+)?(.+)$/) ||
    text.match(/^(?:kill|close)\s+(?:the\s+)?(.+?)\s+terminal$/);
  if (killNamedTerminalMatch) {
    const target = killNamedTerminalMatch[1].trim();
    const index = parseNumber(target);
    if (index !== undefined && index >= 1) {
      return { type: 'killTerminal', index };
    }
    if (target && !isPlaceholderArg(target)) {
      return { type: 'killTerminal', name: target };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'run command' ||
    text === 'run a command' ||
    text === 'run in terminal' ||
    text === 'run in the terminal'
  ) {
    return { type: 'runTerminalCommand', command: '' };
  }
  const runTerminalMatch =
    text.match(
      /^(?:run|execute)\s+(?:the\s+)?command\s+(.+)$/,
    ) ||
    text.match(/^run\s+(?:in\s+)?(?:the\s+)?terminal\s+(.+)$/) ||
    text.match(/^terminal\s+command\s+(.+)$/) ||
    text.match(/^run\s+(.+?)\s+in\s+(?:the\s+)?terminal$/);
  if (runTerminalMatch) {
    const command = runTerminalMatch[1].trim();
    const reserved = [
      'tests',
      'the tests',
      'test',
      'this',
      'it',
      'this file',
      'the file',
      'build',
    ];
    if (command && !reserved.includes(command) && !isPlaceholderArg(command)) {
      return { type: 'runTerminalCommand', command };
    }
    if (reserved.includes(command)) {
      // "run tests in the terminal" — fall through to run/test below.
    } else {
      return { type: 'unknown', raw };
    }
  }
  if (
    text === 'toggle sidebar' ||
    text === 'hide sidebar' ||
    text === 'show sidebar' ||
    text === 'toggle file explorer' ||
    text === 'show file explorer'
  ) {
    return { type: 'toggleSidebar' };
  }
  if (
    text === 'toggle panel' ||
    text === 'hide panel' ||
    text === 'show panel' ||
    text === 'toggle bottom panel'
  ) {
    return { type: 'togglePanel' };
  }

  // --- Display / accessibility -------------------------------------------
  if (
    text === 'turn on high contrast' ||
    text === 'enable high contrast' ||
    text === 'high contrast on' ||
    text === 'turn high contrast on'
  ) {
    return { type: 'highContrastOn' };
  }
  if (
    text === 'turn off high contrast' ||
    text === 'disable high contrast' ||
    text === 'high contrast off' ||
    text === 'turn high contrast off'
  ) {
    return { type: 'highContrastOff' };
  }
  if (
    text === 'make the text bigger' ||
    text === 'make text bigger' ||
    text === 'increase font size' ||
    text === 'increase text size' ||
    text === 'bigger text'
  ) {
    return { type: 'fontSizeBigger' };
  }
  if (
    text === 'make the text smaller' ||
    text === 'make text smaller' ||
    text === 'decrease font size' ||
    text === 'decrease text size' ||
    text === 'smaller text'
  ) {
    return { type: 'fontSizeSmaller' };
  }
  if (
    text === 'turn on word wrap' ||
    text === 'enable word wrap' ||
    text === 'word wrap on'
  ) {
    return { type: 'wordWrapOn' };
  }
  if (
    text === 'turn off word wrap' ||
    text === 'disable word wrap' ||
    text === 'word wrap off'
  ) {
    return { type: 'wordWrapOff' };
  }
  if (
    text === 'turn on screen reader mode' ||
    text === 'enable screen reader mode' ||
    text === 'screen reader mode on'
  ) {
    return { type: 'screenReaderOn' };
  }
  if (
    text === 'turn off screen reader mode' ||
    text === 'disable screen reader mode' ||
    text === 'screen reader mode off'
  ) {
    return { type: 'screenReaderOff' };
  }
  // --- Settings by voice ---------------------------------------------------
  // Verbosity, speech rate, theme, absolute font size, Hindi/English
  // language, and reading the current settings back. Exact phrases and
  // anchored number forms only, so dictation ("type set font size to
  // 18") and code generation never land here. Hindi exact phrases are
  // in the tables above; the parameterized Hindi number forms
  // ("फ़ॉन्ट साइज़ अठारह करो", "font size atharah karo") are here.
  if (
    text === 'read my settings' ||
    text === 'read current settings' ||
    text === 'read the current settings' ||
    text === 'what are my settings' ||
    text === 'what are the current settings' ||
    text === 'current settings' ||
    text === 'my settings' ||
    text === 'settings'
  ) {
    return { type: 'readSettings' };
  }
  if (
    text === 'verbosity brief' ||
    text === 'set verbosity to brief' ||
    text === 'set verbosity brief' ||
    text === 'brief verbosity' ||
    text === 'be brief' ||
    text === 'talk less' ||
    text === 'shorter confirmations' ||
    text === 'short confirmations'
  ) {
    return { type: 'setVerbosity', verbosity: 'brief' };
  }
  if (
    text === 'verbosity normal' ||
    text === 'set verbosity to normal' ||
    text === 'set verbosity normal' ||
    text === 'normal verbosity' ||
    text === 'talk normally' ||
    text === 'normal confirmations'
  ) {
    return { type: 'setVerbosity', verbosity: 'normal' };
  }
  if (
    text === 'speak faster' ||
    text === 'talk faster' ||
    text === 'faster speech' ||
    text === 'increase speech rate' ||
    text === 'speech rate faster'
  ) {
    return { type: 'speechRateFaster' };
  }
  if (
    text === 'speak slower' ||
    text === 'talk slower' ||
    text === 'slower speech' ||
    text === 'decrease speech rate' ||
    text === 'speech rate slower'
  ) {
    return { type: 'speechRateSlower' };
  }
  const speechRateMatch =
    text.match(/^(?:बोलने की गति|आवाज़ की गति|आवाज की गति) (.+?) करो$/) ||
    text.match(/^(?:bolne ki gati|awaaz ki gati|speech rate) (.+?) karo$/) ||
    text.match(
      /^(?:set )?(?:speech|speaking|voice) rate (?:to )?(.+?)(?: words per minute| wpm)?$/,
    );
  if (speechRateMatch) {
    const rate = parseNumber(speechRateMatch[1].trim());
    if (rate !== undefined && rate >= 1) {
      return { type: 'setSpeechRate', rate };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'dark theme' ||
    text === 'switch to dark theme' ||
    text === 'use dark theme' ||
    text === 'use dark mode' ||
    text === 'dark mode'
  ) {
    return { type: 'setTheme', theme: 'dark' };
  }
  if (
    text === 'light theme' ||
    text === 'switch to light theme' ||
    text === 'use light theme' ||
    text === 'use light mode' ||
    text === 'light mode'
  ) {
    return { type: 'setTheme', theme: 'light' };
  }
  if (
    text === 'high contrast theme' ||
    text === 'switch to high contrast theme' ||
    text === 'use high contrast theme'
  ) {
    return { type: 'setTheme', theme: 'highContrast' };
  }
  const fontSizeMatch =
    text.match(/^(?:फ़ॉन्ट साइज़|फॉन्ट साइज़|फ़ॉन्ट आकार|टेक्स्ट साइज़) (.+?) करो$/) ||
    text.match(/^(?:font size|text size) (.+?) karo$/) ||
    text.match(/^(?:set )?(?:font|text) size (?:to )?(.+)$/);
  if (fontSizeMatch) {
    const size = parseNumber(fontSizeMatch[1].trim());
    if (size !== undefined && size >= 1) {
      return { type: 'setFontSize', size };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'set language to hindi' ||
    text === 'switch language to hindi' ||
    text === 'language hindi' ||
    text === 'speak hindi' ||
    text === 'hindi language'
  ) {
    return { type: 'setLanguage', language: 'hi' };
  }
  if (
    text === 'set language to english' ||
    text === 'switch language to english' ||
    text === 'language english' ||
    text === 'speak english' ||
    text === 'english language'
  ) {
    return { type: 'setLanguage', language: 'en' };
  }
  // --- Packages by voice ---------------------------------------------------
  // List dependencies/scripts, install one package (proposal only —
  // the handler reads the exact command back and waits for a yes),
  // and check for outdated packages. Anchored phrases only, and this
  // block sits after dictation, so "type install package lodash"
  // still dictates. Bare "add <name>" is deliberately not an
  // install: "add bookmark" and "add a function" own that verb.
  // Hindi exact phrases are in the tables above; the parameterized
  // Hindi install forms are with the regexes below.
  if (
    text === 'list dependencies' ||
    text === 'show dependencies' ||
    text === 'read dependencies' ||
    text === 'what dependencies do i have' ||
    text === 'what are my dependencies' ||
    text === 'my dependencies' ||
    text === 'dependencies'
  ) {
    return { type: 'listDependencies', kind: 'all' };
  }
  if (
    text === 'list dev dependencies' ||
    text === 'show dev dependencies' ||
    text === 'read dev dependencies' ||
    text === 'list development dependencies' ||
    text === 'what are my dev dependencies' ||
    text === 'my dev dependencies' ||
    text === 'dev dependencies'
  ) {
    return { type: 'listDependencies', kind: 'devDependencies' };
  }
  if (
    text === 'list production dependencies' ||
    text === 'show production dependencies' ||
    text === 'list runtime dependencies'
  ) {
    return { type: 'listDependencies', kind: 'dependencies' };
  }
  if (
    text === 'list scripts' ||
    text === 'show scripts' ||
    text === 'read scripts' ||
    text === 'list package scripts' ||
    text === 'show package scripts' ||
    text === 'what scripts do i have' ||
    text === 'what are my scripts' ||
    text === 'my scripts' ||
    text === 'package scripts'
  ) {
    return { type: 'listPackageScripts' };
  }
  if (
    text === 'check for outdated packages' ||
    text === 'check outdated packages' ||
    text === 'check for outdated dependencies' ||
    text === 'are any packages outdated' ||
    text === 'which packages are outdated' ||
    text === 'outdated packages' ||
    text === 'check package updates' ||
    text === 'check for package updates'
  ) {
    return { type: 'checkOutdatedPackages' };
  }
  if (
    text === 'confirm install' ||
    text === 'confirm the install' ||
    text === 'confirm package install'
  ) {
    return { type: 'confirmInstallPackage' };
  }
  if (
    text === 'cancel install' ||
    text === 'cancel the install' ||
    text === 'cancel package install'
  ) {
    return { type: 'cancelInstallPackage' };
  }
  const installMatch =
    text.match(
      /^(?:npm install|yarn add|pnpm add|install)\s+(?:package\s+|dependency\s+)?(.+)$/,
    ) ||
    text.match(/^add\s+(?:package|dependency)\s+(.+)$/) ||
    text.match(/^add\s+((?:dev|development) dependency\s+.+)$/) ||
    // Hindi / Hinglish word order: the name comes first
    // ("lodash इंस्टॉल करो", "lodash install karo", "देव डिपेंडेंसी
    // typescript इंस्टॉल करो"). Exact confirm/cancel phrases
    // ("हाँ इंस्टॉल करो", "install mat karo") are table hits far
    // above and never reach here as a package name.
    text.match(/^(.+?)\s+(?:इंस्टॉल करो|इंस्टॉल कर दो|पैकेज लगाओ)$/) ||
    text.match(/^(.+?)\s+install karo$/);
  if (installMatch) {
    let name = installMatch[1].trim();
    let dev = false;
    const devPrefix = name.match(
      /^(?:(?:dev|development) dependency|देव डिपेंडेंसी)\s+(.+)$/,
    );
    if (devPrefix) {
      dev = true;
      name = devPrefix[1].trim();
    }
    name = name.replace(/^(?:package|पैकेज)\s+/, '').trim();
    const devSuffix = name.match(
      /^(.+?)\s+as (?:a )?(?:dev|development)(?: dependency)?$/,
    );
    if (devSuffix) {
      dev = true;
      name = devSuffix[1].trim();
    }
    name = name.replace(/\s+(?:package|पैकेज)$/, '').trim();
    if (
      name &&
      name !== 'package' &&
      name !== 'dependency' &&
      name !== 'पैकेज' &&
      name !== 'haan' &&
      name !== 'हाँ' &&
      name !== 'mat' &&
      name !== 'मत'
    ) {
      return { type: 'installPackage', name, dev };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'read for braille' ||
    text === 'read this for braille' ||
    text === 'make a braille copy' ||
    text === 'braille copy'
  ) {
    return { type: 'readForBraille' };
  }
  if (
    text === 'show braille' ||
    text === 'show braille display' ||
    text === 'braille display' ||
    text === 'show the braille display'
  ) {
    return { type: 'showBraille' };
  }
  if (
    text === 'pan braille forward' ||
    text === 'braille forward' ||
    text === 'braille pan forward'
  ) {
    return { type: 'braillePanForward' };
  }
  if (
    text === 'pan braille back' ||
    text === 'braille back' ||
    text === 'braille pan back'
  ) {
    return { type: 'braillePanBack' };
  }
  const routeMatch = text.match(/^route to (?:braille )?cell (.+)$/);
  if (routeMatch) {
    const cell = parseNumber(routeMatch[1].trim());
    if (cell !== undefined && cell >= 1) {
      return { type: 'brailleRouteToCell', cell };
    }
  }

  // --- Bookmarks + clipboard ----------------------------------------------
  // Named places ("bookmark this line named login", "go to bookmark
  // login") and voice copy/read/paste. This block sits before "open
  // file" and "go to line" so "go to bookmark login" is never read as
  // a line number or a symbol. A captured name that is really the
  // command's own scaffolding ("bookmark this line named", name
  // missing) falls through to unknown instead of creating a bookmark
  // called "named". Paste is two-step: "paste clipboard" only
  // proposes (the handler reads the clipboard back and asks), and
  // "confirm paste" / a bare "yes" while it is pending applies it.
  if (
    text === 'list bookmarks' ||
    text === 'list my bookmarks' ||
    text === 'show bookmarks' ||
    text === 'show my bookmarks' ||
    text === 'my bookmarks' ||
    text === 'what bookmarks do i have' ||
    text === 'read bookmarks' ||
    text === 'read my bookmarks'
  ) {
    return { type: 'listBookmarks' };
  }
  const goBookmarkMatch = text.match(
    /^(?:go to|goto|jump to|open) bookmark (.+)$/,
  );
  if (goBookmarkMatch) {
    const name = goBookmarkMatch[1]
      .replace(/^(?:named|called)\s+/, '')
      .replace(/^["']|["']$/g, '')
      .trim();
    if (isUsableBookmarkName(name)) {
      return { type: 'goToBookmark', name };
    }
  }
  if (
    text === 'delete bookmark' ||
    text === 'remove bookmark' ||
    text === 'delete this bookmark' ||
    text === 'remove this bookmark' ||
    text === 'delete the bookmark on this line' ||
    text === 'remove the bookmark on this line'
  ) {
    return { type: 'deleteBookmark' };
  }
  const deleteBookmarkMatch = text.match(
    /^(?:delete|remove|clear|forget) bookmark (.+)$/,
  );
  if (deleteBookmarkMatch) {
    const name = deleteBookmarkMatch[1]
      .replace(/^(?:named|called)\s+/, '')
      .replace(/^["']|["']$/g, '')
      .trim();
    if (isUsableBookmarkName(name)) {
      return { type: 'deleteBookmark', name };
    }
  }
  if (
    text === 'bookmark this line' ||
    text === 'bookmark this' ||
    text === 'bookmark here' ||
    text === 'bookmark' ||
    text === 'add a bookmark' ||
    text === 'add bookmark' ||
    text === 'set a bookmark' ||
    text === 'add a bookmark here' ||
    text === 'add bookmark here' ||
    text === 'bookmark this line here'
  ) {
    return { type: 'addBookmark' };
  }
  const addBookmarkMatch =
    text.match(
      /^bookmark (?:this line|this|here|the current line|current line) (?:named|called|as) (.+)$/,
    ) ||
    text.match(
      /^(?:add|set|create|make) (?:a )?bookmark (?:named|called|as) (.+)$/,
    ) ||
    text.match(/^bookmark (?:named|called) (.+)$/) ||
    text.match(/^bookmark (.+)$/);
  if (addBookmarkMatch) {
    const name = addBookmarkMatch[1].replace(/^["']|["']$/g, '').trim();
    // "bookmark this line named" (name missing) reaches the bare
    // "bookmark <name>" pattern as "this line named" — scaffolding,
    // not a name.
    if (
      isUsableBookmarkName(name) &&
      !/^(?:this|here|the current line|current line)\b/.test(name)
    ) {
      return { type: 'addBookmark', name };
    }
  }
  if (
    text === 'copy this line' ||
    text === 'copy line' ||
    text === 'copy the line' ||
    text === 'copy current line' ||
    text === 'copy the current line'
  ) {
    return { type: 'copyLine' };
  }
  if (
    text === 'copy selection' ||
    text === 'copy the selection' ||
    text === 'copy selected text' ||
    text === 'copy what i selected' ||
    text === 'copy this' ||
    text === 'copy'
  ) {
    return { type: 'copySelection' };
  }
  if (
    text === 'read clipboard' ||
    text === 'read the clipboard' ||
    text === 'what is in the clipboard' ||
    text === "what's in the clipboard" ||
    text === 'what is on the clipboard' ||
    text === "what's on the clipboard" ||
    text === 'clipboard contents' ||
    text === 'read copied text' ||
    text === 'what did i copy'
  ) {
    return { type: 'readClipboard' };
  }
  if (
    text === 'confirm paste' ||
    text === 'confirm the paste' ||
    text === 'yes paste' ||
    text === 'yes paste it' ||
    text === 'yes paste that'
  ) {
    return { type: 'confirmPaste' };
  }
  if (
    text === 'cancel paste' ||
    text === 'cancel the paste' ||
    text === "don't paste" ||
    text === 'do not paste'
  ) {
    return { type: 'cancelPaste' };
  }
  if (
    text === 'paste clipboard' ||
    text === 'paste the clipboard' ||
    text === 'paste from clipboard' ||
    text === 'paste from the clipboard' ||
    text === 'paste' ||
    text === 'paste here' ||
    text === 'paste it' ||
    text === 'paste it here' ||
    text === 'paste that here'
  ) {
    return { type: 'pasteClipboard' };
  }

  const noteIntent = parseEnglishNotesCommand(text, raw);
  if (noteIntent) {
    return noteIntent;
  }

  // --- Open a file ------------------------------------------------------
  const openMatch = text.match(/^open\s+(?:file\s+)?(.+)$/);
  if (openMatch) {
    const name = openMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'openFile', name };
    }
  }

  // --- Go to a line ------------------------------------------------------
  const lineMatch = text.match(
    /^(?:go to|goto|jump to|line)\s+(?:line\s+)?(.+)$/,
  );
  if (lineMatch) {
    const line = parseNumber(lineMatch[1]);
    if (line !== undefined && line >= 1) {
      return { type: 'goToLine', line };
    }
  }

  // --- Go to a symbol ----------------------------------------------------
  const symbolMatch = text.match(
    /^(?:go to|goto|jump to|find)\s+(function|symbol|method|constructor|class|interface|enum|struct)\s+(.+)$/,
  );
  if (symbolMatch) {
    const kindWord = symbolMatch[1];
    const kind =
      kindWord === 'class' ||
      kindWord === 'interface' ||
      kindWord === 'enum' ||
      kindWord === 'struct'
        ? ('class' as const)
        : kindWord === 'symbol'
          ? undefined
          : ('function' as const);
    const name = symbolMatch[2].trim();
    return kind ? { type: 'goToSymbol', name, kind } : { type: 'goToSymbol', name };
  }

  // --- Reading -----------------------------------------------------------
  // Where am I / spell-check / selection. Exact phrases, checked
  // before the read-* phrases below so "read character by character"
  // is never read as a plain read, and "what is selected" never as
  // read-selection (which reads the text but not its extent).
  if (
    text === 'where am i' ||
    text === 'where am i in this file' ||
    text === 'where am i in the file' ||
    text === 'what function am i in' ||
    text === 'which function am i in' ||
    text === 'what class am i in' ||
    text === 'which class am i in' ||
    text === 'which file am i in' ||
    text === 'what file am i in' ||
    text === 'tell me where i am'
  ) {
    return { type: 'whereAmI' };
  }
  if (
    text === 'spell this word' ||
    text === 'spell the word' ||
    text === 'spell current word' ||
    text === 'spell the current word' ||
    text === 'spell word' ||
    text === 'how is this word spelled' ||
    text === 'how do you spell this word'
  ) {
    return { type: 'spellWord' };
  }
  if (
    text === 'read character by character' ||
    text === 'read this character by character' ||
    text === 'read it character by character' ||
    text === 'character by character' ||
    text === 'spell this out' ||
    text === 'spell it out' ||
    text === 'spell selection' ||
    text === 'spell the selection'
  ) {
    return { type: 'readCharacters' };
  }
  if (
    text === 'what is selected' ||
    text === "what's selected" ||
    text === 'what have i selected' ||
    text === 'what did i select' ||
    text === 'describe selection' ||
    text === 'describe the selection'
  ) {
    return { type: 'whatIsSelected' };
  }
  if (
    text === 'read line' ||
    text === 'read this line' ||
    text === 'read current line' ||
    text === 'read the line' ||
    text === "what's this line" ||
    text === 'what is this line'
  ) {
    return { type: 'readLine' };
  }
  if (
    text === 'read selection' ||
    text === 'read selected text' ||
    text === 'read this' ||
    text === 'read what i selected' ||
    text === 'read the selection'
  ) {
    return { type: 'readSelection' };
  }
  if (
    text === 'read file' ||
    text === 'read whole file' ||
    text === 'read the file' ||
    text === 'read entire file'
  ) {
    return { type: 'readFile' };
  }
  if (
    text === 'continue reading' ||
    text === 'keep reading' ||
    text === 'read more' ||
    text === 'read on' ||
    text === 'continue' ||
    text === 'more'
  ) {
    return { type: 'continueReading' };
  }
  if (
    text === 'read terminal' ||
    text === 'read the terminal' ||
    text === 'read terminal output' ||
    text === 'read the terminal output' ||
    text === 'what did it print' ||
    text === 'what did the terminal say' ||
    text === 'what did it say' ||
    text === 'what happened in the terminal' ||
    text === 'terminal output'
  ) {
    return { type: 'readTerminal' };
  }
  if (
    text === 'read it all' ||
    text === 'read all terminal output' ||
    text === 'read the whole terminal' ||
    text === 'read the whole terminal output' ||
    text === 'read entire terminal output'
  ) {
    return { type: 'readTerminalAll' };
  }
  if (
    text === 'read errors' ||
    text === 'read problems' ||
    text === 'read the errors' ||
    text === 'read the problems' ||
    text === "what's wrong" ||
    text === 'what is wrong' ||
    text === 'show errors' ||
    text === 'show problems'
  ) {
    return { type: 'readProblems' };
  }
  if (
    text === 'list errors' ||
    text === 'list problems' ||
    text === 'list errors in this file' ||
    text === 'list errors in the file' ||
    text === 'list problems in this file' ||
    text === 'errors in this file' ||
    text === 'how many errors in this file' ||
    text === 'how many problems in this file'
  ) {
    return { type: 'listErrors', scope: 'file' };
  }
  if (
    text === 'list errors in workspace' ||
    text === 'list errors in the workspace' ||
    text === 'list problems in the workspace' ||
    text === 'list errors in project' ||
    text === 'list errors in the project' ||
    text === 'list all errors' ||
    text === 'list all problems' ||
    text === 'all errors' ||
    text === 'errors in workspace' ||
    text === 'errors in the workspace' ||
    text === 'how many errors in the workspace' ||
    text === 'how many errors in the project' ||
    text === 'how many problems in the workspace'
  ) {
    return { type: 'listErrors', scope: 'workspace' };
  }
  if (
    text === 'next error' ||
    text === 'next problem' ||
    text === 'go to next error' ||
    text === 'go to the next error' ||
    text === 'jump to next error' ||
    text === 'jump to the next problem'
  ) {
    return { type: 'nextError' };
  }
  if (
    text === 'previous error' ||
    text === 'prev error' ||
    text === 'previous problem' ||
    text === 'prev problem' ||
    text === 'go to previous error' ||
    text === 'go to the previous error' ||
    text === 'jump to previous error' ||
    text === 'jump to the previous problem'
  ) {
    return { type: 'prevError' };
  }
  if (
    text === 'first error' ||
    text === 'first problem' ||
    text === 'go to first error' ||
    text === 'go to the first error'
  ) {
    return { type: 'firstError' };
  }
  if (
    text === 'last error' ||
    text === 'last problem' ||
    text === 'go to last error' ||
    text === 'go to the last error'
  ) {
    return { type: 'lastError' };
  }

  // --- Run / test / build -------------------------------------------------
  if (
    text === 'which tests failed' ||
    text === 'which tests failed and why' ||
    text === 'what tests failed' ||
    text === 'which tests passed' ||
    text === 'what tests passed' ||
    text === 'read test results' ||
    text === 'read the test results' ||
    text === 'test results' ||
    text === 'show test results' ||
    text === 'how did the tests go'
  ) {
    return { type: 'readTestResults' };
  }
  // --- Spoken TDD loop ------------------------------------------------
  // "test this function" generates the test, runs it, and arms the loop;
  // "fix this failure" reads the failure and proposes a fix, applied
  // only after two yeses. Bare "yes" / "no" answer the pending fix and
  // safely say so when nothing is waiting.
  if (
    text === 'test this function' ||
    text === 'test this function and fix it' ||
    text === 'test this'
  ) {
    return { type: 'tddTestFunction' };
  }
  if (
    text === 'run the tests and fix what fails' ||
    text === 'run tests and fix what fails' ||
    text === 'run the tests and fix them' ||
    text === 'test and fix' ||
    text === 'run tests and fix failures'
  ) {
    return { type: 'tddRunAndFix' };
  }
  if (
    text === 'fix this failure' ||
    text === 'fix the failure' ||
    text === 'fix this test failure' ||
    text === 'fix it' ||
    text === 'fix the failing test'
  ) {
    return { type: 'tddFixFailure' };
  }
  if (
    text === 'yes' ||
    text === 'yes apply it' ||
    text === 'yes fix it' ||
    text === 'yes do it' ||
    text === 'apply the fix' ||
    text === 'yes apply the fix' ||
    text === 'go ahead'
  ) {
    return { type: 'tddConfirmFix' };
  }
  if (
    text === 'no' ||
    text === 'no do not fix it' ||
    text === "don't fix it" ||
    text === 'do not fix it' ||
    text === 'cancel the fix' ||
    text === 'cancel fix' ||
    text === 'never mind'
  ) {
    return { type: 'tddCancelFix' };
  }

  // --- Web preview reader -------------------------------------------------
  // "read this page" reads the URL from the blindCoders.previewUrl
  // setting; "read this page <url>" / "preview <url>" reads that URL.
  // The page is fetched and its HTML parsed — no browser involved, so
  // JavaScript-rendered pages come back (nearly) empty.
  if (
    text === 'read this page' ||
    text === 'read the page' ||
    text === 'preview this page' ||
    text === 'preview the page' ||
    text === 'read this preview' ||
    text === "what's on this page" ||
    text === 'what is on this page'
  ) {
    return { type: 'readPage' };
  }
  if (
    text.startsWith('read this page ') ||
    text.startsWith('read the page ') ||
    text.startsWith('preview this page ') ||
    text.startsWith('preview the page ') ||
    text.startsWith('preview page ') ||
    text.startsWith('preview ')
  ) {
    return { type: 'readPage', url: extractSpokenUrl(text) };
  }
  if (
    text === 'read the headings' ||
    text === 'read headings' ||
    text === 'list headings' ||
    text === 'what headings are there' ||
    text === 'show headings'
  ) {
    return { type: 'readPageHeadings' };
  }
  if (
    text === 'what buttons are there' ||
    text === 'read the buttons' ||
    text === 'list buttons' ||
    text === 'what buttons' ||
    text === 'show buttons'
  ) {
    return { type: 'readPageButtons' };
  }
  if (
    text === 'read the links' ||
    text === 'read links' ||
    text === 'list links' ||
    text === 'what links are there' ||
    text === 'show links'
  ) {
    return { type: 'readPageLinks' };
  }
  if (
    text === 'which images are missing alt text' ||
    text === 'which images have no alt text' ||
    text === 'what images are missing alt text' ||
    text === 'images missing alt text' ||
    text === 'read images missing alt text'
  ) {
    return { type: 'readPageMissingAlt' };
  }
  // --- Test runner: scoped runs, rerun failed, summary history --------
  // "Run tests in this file", "run the test named …", "rerun the
  // failed tests", "test summary history". A known runner's command
  // runs at once; a command whose runner could not be identified is
  // only proposed by the handler and waits for a spoken yes (bare
  // yes/no route through the pending block above).
  if (
    text === 'test summary history' ||
    text === 'test history' ||
    text === 'show test history' ||
    text === 'show the test history' ||
    text === 'previous test results' ||
    text === 'past test results' ||
    text === 'test run history'
  ) {
    return { type: 'testSummaryHistory' };
  }
  if (
    text === 'rerun failed tests' ||
    text === 'rerun the failed tests' ||
    text === 're-run failed tests' ||
    text === 're-run the failed tests' ||
    text === 'run failed tests again' ||
    text === 'run the failed tests again' ||
    text === 'rerun the failures' ||
    text === 'rerun failures'
  ) {
    return { type: 'rerunFailedTests' };
  }
  if (
    text === 'confirm test command' ||
    text === 'confirm the test command'
  ) {
    return { type: 'confirmTestCommand' };
  }
  if (
    text === 'cancel test command' ||
    text === 'cancel the test command'
  ) {
    return { type: 'cancelTestCommand' };
  }
  if (
    text === 'run tests in this file' ||
    text === 'run the tests in this file' ||
    text === 'run tests in the current file' ||
    text === 'run the tests in the current file' ||
    text === 'run tests in current file' ||
    text === 'test this file'
  ) {
    return { type: 'runTestsInFile' };
  }
  // One test by name, optionally in a named file. "Named/called" (or
  // "single/only") is required so "run test auth" is never guessed to
  // be a name when it might be a file.
  const singleTestInFileMatch = text.match(
    /^run\s+(?:only\s+)?(?:the\s+)?(?:single\s+|one\s+)?test\s+(?:named|called)\s+(.+?)\s+in\s+(?:the\s+)?file\s+(.+)$/,
  );
  if (singleTestInFileMatch) {
    const name = singleTestInFileMatch[1]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    const file = singleTestInFileMatch[2]
      .replace(/^[\"']|[\"']$/g, '')
      .trim();
    if (name && file && !isPlaceholderArg(name) && !isPlaceholderArg(file)) {
      return { type: 'runSingleTest', name, file };
    }
    return { type: 'unknown', raw };
  }
  const singleTestMatch =
    text.match(
      /^run\s+(?:only\s+)?(?:the\s+)?(?:single\s+|one\s+)?test\s+(?:named|called)\s+(.+)$/,
    ) ||
    text.match(/^run\s+(?:only\s+)?(?:the\s+)?single\s+test\s+(.+)$/);
  if (singleTestMatch) {
    const name = singleTestMatch[1].replace(/^[\"']|[\"']$/g, '').trim();
    if (name && !isPlaceholderArg(name)) {
      return { type: 'runSingleTest', name };
    }
    return { type: 'unknown', raw };
  }
  const testsInFileMatch =
    text.match(/^run\s+(?:the\s+)?tests?\s+in\s+(?:the\s+)?file\s+(.+)$/) ||
    text.match(/^run\s+(?:the\s+)?tests?\s+in\s+(.+)$/);
  if (testsInFileMatch) {
    const file = testsInFileMatch[1].replace(/^[\"']|[\"']$/g, '').trim();
    // "Run tests in the terminal" is the plain run, not a file.
    if (file === 'terminal' || file === 'the terminal') {
      return { type: 'runTests' };
    }
    if (file && !isPlaceholderArg(file)) {
      return { type: 'runTestsInFile', file };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'run tests' ||
    text === 'run the tests' ||
    text === 'run test' ||
    text === 'test'
  ) {
    return { type: 'runTests' };
  }
  const taskIntent = parseTaskPhrase(text, raw);
  if (taskIntent) {
    return taskIntent;
  }
  if (
    text === 'build' ||
    text === 'build project' ||
    text === 'build the project' ||
    text === 'run build' ||
    text === 'run the build'
  ) {
    return { type: 'build' };
  }
  if (text === 'run' || text === 'run this' || text === 'run it' || text === 'run this file') {
    return { type: 'run' };
  }

  // --- File actions -------------------------------------------------------
  if (text === 'save' || text === 'save file' || text === 'save this file') {
    return { type: 'save' };
  }
  if (
    text === 'close' ||
    text === 'close file' ||
    text === 'close editor' ||
    text === 'close this file'
  ) {
    return { type: 'closeEditor' };
  }

  // --- Git ---------------------------------------------------------------
  // Detailed, read-only git detail. These exact phrases come before
  // the generic status/commit/checkout patterns below so "detailed
  // git status" can never be read as a commit message or a branch.
  if (
    text === 'detailed git status' ||
    text === 'git status in detail' ||
    text === 'full git status' ||
    text === 'git status details' ||
    text === 'detailed status' ||
    text === 'what changed in detail'
  ) {
    return { type: 'gitStatusDetailed' };
  }
  if (
    text === 'diff summary' ||
    text === 'summarize the diff' ||
    text === 'summarise the diff' ||
    text === 'summarize changes' ||
    text === 'summarise changes' ||
    text === 'how many lines changed' ||
    text === 'lines changed per file' ||
    text === 'diff summary per file'
  ) {
    return { type: 'gitDiffSummary' };
  }
  if (
    text === 'list branches' ||
    text === 'show branches' ||
    text === 'what branches are there' ||
    text === 'which branches are there' ||
    text === 'list all branches' ||
    text === 'show all branches' ||
    text === 'branch list'
  ) {
    return { type: 'gitListBranches' };
  }
  if (
    text === 'list stashes' ||
    text === 'show stashes' ||
    text === 'stash list' ||
    text === 'show stash' ||
    text === 'list stash' ||
    text === 'what is stashed' ||
    text === "what's stashed"
  ) {
    return { type: 'gitStashList' };
  }
  // "last commits" / "last 3 commits" / "show the last five commits".
  // The count goes through parseNumber (digits, English and Hindi
  // number words); the handler clamps it to a speakable range.
  const lastCommitsMatch = text.match(
    /^(?:show |read |list )?(?:the )?(?:last|recent)(?: (.+?))? commits?$/,
  );
  if (lastCommitsMatch) {
    const countText = lastCommitsMatch[1]?.trim();
    if (!countText) {
      return { type: 'gitLastCommits' };
    }
    const count = parseNumber(countText);
    if (count !== undefined && count >= 1) {
      return { type: 'gitLastCommits', count };
    }
  }
  if (
    text === 'commit history' ||
    text === 'show commit history' ||
    text === 'recent commit history'
  ) {
    return { type: 'gitLastCommits' };
  }
  if (
    text === 'git status' ||
    text === 'what changed' ||
    text === 'what has changed' ||
    text === 'show changes' ||
    text === 'show git status' ||
    text === 'what has changed in git'
  ) {
    return { type: 'gitStatus' };
  }
  if (
    text === 'what branch am i on' ||
    text === 'which branch am i on' ||
    text === 'what branch' ||
    text === 'which branch' ||
    text === 'current branch' ||
    text === 'show branch' ||
    text === 'show current branch' ||
    text === 'what is the current branch'
  ) {
    return { type: 'gitBranch' };
  }
  if (
    text === 'push' ||
    text === 'push changes' ||
    text === 'git push' ||
    text === 'push to remote'
  ) {
    return { type: 'gitPush' };
  }
  const commitMatch = text.match(
    /^commit(?: this)?(?: with message| message| with)? (.+)$/,
  );
  if (commitMatch) {
    const message = commitMatch[1].replace(/^["']|["']$/g, '').trim();
    if (message && !isPlaceholderArg(message)) {
      return { type: 'gitCommit', message };
    }
  }
  const checkoutMatch = text.match(
    /^(?:switch to|switch|checkout)(?: branch)? (.+)$/,
  );
  if (checkoutMatch) {
    const branch = checkoutMatch[1]
      .replace(/^["']|["']$/g, '')
      .replace(/\s+branch$/, '')
      .trim();
    if (branch && !isPlaceholderArg(branch)) {
      return { type: 'gitCheckout', branch };
    }
  }

  // --- Voice GitHub: pull requests --------------------------------------
  // "create a pull request" drafts from the branch's commits and asks
  // for confirmation before anything is created on GitHub. "review the
  // pull request" starts a hunk-by-hunk PR review (the same next /
  // previous / approve / undo phrases as local diff review then apply
  // to the PR). Conflict choices are ours / theirs / both, per block
  // or for a whole file.
  if (
    text === 'create a pull request' ||
    text === 'create pull request' ||
    text === 'open a pull request' ||
    text === 'open pull request' ||
    text === 'make a pull request'
  ) {
    return { type: 'createPullRequest' };
  }
  const prTitleMatch = text.match(
    /^(?:title (?:it|the pull request|this pull request)|set (?:the )?pull request title(?: to)?) (.+)$/,
  );
  if (prTitleMatch) {
    const title = prTitleMatch[1].replace(/^["']|["']$/g, '').trim();
    if (title) {
      return { type: 'setPrTitle', title };
    }
  }
  const prDescMatch = text.match(
    /^(?:describe (?:it|the pull request|this pull request)(?: as)?|(?:the )?pull request description is|set (?:the )?pull request description(?: to)?) (.+)$/,
  );
  if (prDescMatch) {
    const description = prDescMatch[1].replace(/^["']|["']$/g, '').trim();
    if (description) {
      return { type: 'setPrDescription', description };
    }
  }
  if (
    text === 'confirm pull request' ||
    text === 'confirm the pull request' ||
    text === 'yes create the pull request' ||
    text === 'yes create it' ||
    text === 'create it'
  ) {
    return { type: 'confirmPullRequest' };
  }
  if (
    text === 'cancel the pull request' ||
    text === 'cancel pull request' ||
    text === 'never mind the pull request' ||
    text === 'discard the pull request'
  ) {
    return { type: 'cancelPullRequest' };
  }
  if (
    text === 'review the pull request' ||
    text === 'review this pull request' ||
    text === 'review pull request' ||
    text === 'review the pr' ||
    text === 'review this pr'
  ) {
    return { type: 'reviewPullRequest' };
  }
  const reviewPrMatch = text.match(
    /^review (?:the |this )?pull request(?: number)? (.+)$/,
  );
  if (reviewPrMatch) {
    const number = parseNumber(reviewPrMatch[1].trim());
    if (number !== undefined && number >= 1) {
      return { type: 'reviewPullRequest', number };
    }
  }
  const resolveMatch = text.match(
    /^resolve (?:the )?conflicts?(?: in ([a-z0-9._\-/]+))?(?:,? (?:keep|use) (ours|theirs|both))?$/,
  );
  if (resolveMatch) {
    return {
      type: 'resolveConflict',
      ...(resolveMatch[2]
        ? { choice: resolveMatch[2] as 'ours' | 'theirs' | 'both' }
        : {}),
      ...(resolveMatch[1] ? { file: resolveMatch[1] } : {}),
    };
  }
  if (
    text === 'fix the conflict' ||
    text === 'fix the merge conflict' ||
    text === 'resolve the merge conflict'
  ) {
    return { type: 'resolveConflict' };
  }
  const choiceMatch = text.match(/^(?:keep|use) (ours|theirs|both)$/);
  if (choiceMatch) {
    return {
      type: 'resolveConflictChoice',
      choice: choiceMatch[1] as 'ours' | 'theirs' | 'both',
    };
  }
  if (
    text === 'merge the pull request' ||
    text === 'merge this pull request' ||
    text === 'merge pull request' ||
    text === 'merge the pr'
  ) {
    return { type: 'mergePullRequest' };
  }
  if (
    text === 'set github token' ||
    text === 'set my github token' ||
    text === 'set the github token' ||
    text === 'save github token'
  ) {
    return { type: 'setGitHubToken' };
  }
  if (
    text === 'clear github token' ||
    text === 'remove github token' ||
    text === 'delete github token'
  ) {
    return { type: 'clearGitHubToken' };
  }
  if (
    text === 'set gradium api key' ||
    text === 'set my gradium api key' ||
    text === 'set the gradium api key' ||
    text === 'save gradium api key' ||
    text === 'set gradium key' ||
    text === 'set my gradium key'
  ) {
    return { type: 'setGradiumApiKey' };
  }
  if (
    text === 'clear gradium api key' ||
    text === 'remove gradium api key' ||
    text === 'delete gradium api key' ||
    text === 'clear gradium key' ||
    text === 'remove gradium key'
  ) {
    return { type: 'clearGradiumApiKey' };
  }

  // --- Diff review -------------------------------------------------------
  // "what changed" stays gitStatus (a file list); these are the hunk-by-
  // hunk review walkthrough.
  if (
    text === 'review changes' ||
    text === 'review the changes' ||
    text === 'review my changes' ||
    text === 'review diff' ||
    text === 'review the diff' ||
    text === 'show diff' ||
    text === 'show the diff' ||
    text === 'read diff' ||
    text === 'read the diff'
  ) {
    return { type: 'reviewDiff' };
  }
  if (
    text === 'next change' ||
    text === 'next hunk' ||
    text === 'next diff' ||
    text === 'next diff hunk' ||
    text === 'show next change'
  ) {
    return { type: 'nextDiffHunk' };
  }
  if (
    text === 'previous change' ||
    text === 'prev change' ||
    text === 'previous hunk' ||
    text === 'prev hunk' ||
    text === 'previous diff' ||
    text === 'prev diff' ||
    text === 'show previous change'
  ) {
    return { type: 'prevDiffHunk' };
  }
  if (
    text === 'approve this change' ||
    text === 'approve change' ||
    text === 'approve this' ||
    text === 'approve this hunk' ||
    text === 'approve hunk' ||
    text === 'keep this change' ||
    text === 'keep change' ||
    text === 'approve'
  ) {
    return { type: 'approveDiffHunk' };
  }
  if (
    text === 'undo this change' ||
    text === 'undo change' ||
    text === 'undo this' ||
    text === 'undo this hunk' ||
    text === 'undo hunk' ||
    text === 'revert this change' ||
    text === 'revert change' ||
    text === 'revert this' ||
    text === 'revert this hunk'
  ) {
    return { type: 'undoDiffHunk' };
  }
  // --- Taught phrases (macros) -------------------------------------------
  // Last on purpose: built-ins always win, so a taught phrase can never
  // shadow one. Only an exact normalized match runs a macro.
  const macro = macros.find((m) => normalizedMacroPhrase(m) === text);
  if (macro) {
    return { type: 'runMacro', phrase: macro.phrase };
  }

  return { type: 'unknown', raw };
}
