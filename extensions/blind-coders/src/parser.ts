import { resolveSpokenTemplateName } from './appTemplates';
import { isUsableBookmarkName } from './bookmarks';
import { parseDebugPhrase } from './debugPhrase';
import { parseDictatePhrase } from './dictatePhrase';
import { parseEditingPhrase } from './editingPhrase';
import { normalizeSpokenFileName } from './fileExplorer';
import { parseFileExplorerPhrase } from './fileExplorerPhrase';
import { parseFoldPhrase } from './foldPhrase';
import { parseGitPhrase } from './gitPhrase';
import { parseMultiCursorPhrase } from './multiCursorPhrase';
import { parseHoverPhrase } from './hoverPhrase';
import { parseStructuralPhrase } from './structuralPhrase';
import type { RequestedPair } from './structuralPure';
import { parseDocReadPhrase } from './docReadPhrase';
import type { DocDirection } from './docReadPure';
import { parseCsvTablePhrase } from './csvTablePhrase';
import type { CsvDirection } from './csvTablePure';
import { parseBlamePhrase } from './blamePhrase';
import { parseImportPhrase } from './importPhrase';
import { parseFileFormatPhrase } from './fileFormatPhrase';
import { parseComparePhrase } from './comparePhrase';
import { parseRegexPhrase } from './regexPhrase';
import { parseColourPhrase } from './colourPhrase';
import { parseCronPhrase } from './cronPhrase';
import { parseSqlPhrase } from './sqlPhrase';
import { parseEnvPhrase } from './envPhrase';
import { parseConvertPhrase } from './convertPhrase';
import { parseA11yPhrase } from './a11yPhrase';
import { parseKeysPhrase } from './keysPhrase';
import { parseKeyConflictsPhrase } from './keyConflictsPhrase';
import { parseDockerPhrase } from './dockerPhrase';
import { parseActionsPhrase } from './actionsPhrase';
import { parseCoveragePhrase } from './coveragePhrase';
import { parseTestResultsFilePhrase } from './testResultsFilePhrase';
import { parseStashPhrase } from './stashPhrase';
import type { StashMutation } from './stashPure';
import { parseLicensePhrase } from './licensePhrase';
import { parseGitignorePhrase } from './gitignorePhrase';
import { parseGitattributesPhrase } from './gitattributesPhrase';
import { parseCodeownersPhrase } from './codeownersPhrase';
import { parseIssueTemplatePhrase } from './issueTemplatePhrase';
import { parseMdLinksPhrase } from './mdLinksPhrase';
import { parseChangelogPhrase } from './changelogPhrase';
import { parseTerraformPhrase } from './terraformPhrase';
import { parsePulumiPhrase } from './pulumiPhrase';
import { parsePackerPhrase } from './packerPhrase';
import { parseK8sPhrase } from './k8sPhrase';
import { parseHelmPhrase } from './helmPhrase';
import { parseKustomizePhrase } from './kustomizePhrase';
import { parseSkaffoldPhrase } from './skaffoldPhrase';
import { parseTiltPhrase } from './tiltPhrase';
import { parseDaggerPhrase } from './daggerPhrase';
import { parseIntentRepairPhrase } from './intentRepairPhrase';
import { parseListenBudgetPhrase } from './listenBudgetPhrase';
import { parseWorkflowPlanPhrase } from './workflowPlanPhrase';
import { parseComplexityPhrase } from './complexityPhrase';
import { parseApiSurfacePhrase } from './apiSurfacePhrase';
import { parseTestGapPhrase } from './testGapPhrase';
import { parseEnvUsagePhrase } from './envUsagePhrase';
import { parseTestNamesPhrase } from './testNamesPhrase';
import { parseLockHealthPhrase } from './lockHealthPhrase';
import { parseErrorMemoryPhrase } from './errorMemoryPhrase';
import { parseDiffRiskPhrase } from './diffRiskPhrase';
import { parseWhereWasIPhrase } from './whereWasIPhrase';
import { parseReleaseNotesPhrase } from './releaseNotesPhrase';
import { parseHotFilesPhrase } from './hotFilesPhrase';
import { parseWhatsNewPhrase } from './whatsNewPhrase';
import { parseNixPhrase } from './nixPhrase';
import { parseVagrantPhrase } from './vagrantPhrase';
import { parseDenoPhrase } from './denoPhrase';
import { parseSemverPhrase } from './semverPhrase';
import { parseManifestPhrase } from './manifestPhrase';
import { parseRuntimePhrase } from './runtimePhrase';
import { parseMakefilePhrase } from './makefilePhrase';
import { parseBazelPhrase } from './bazelPhrase';
import { parseCMakePhrase } from './cmakePhrase';
import { parseConanPhrase } from './conanPhrase';
import { parseMavenPhrase } from './mavenPhrase';
import { parseAirflowPhrase } from './airflowPhrase';
import { parseGitlabCiPhrase } from './gitlabCiPhrase';
import { parsePrecommitPhrase } from './precommitPhrase';
import { parseCircleCiPhrase } from './circleCiPhrase';
import { parseAnsiblePhrase } from './ansiblePhrase';
import { parseDbtPhrase } from './dbtPhrase';
import { parseAzurePhrase } from './azurePhrase';
import { parseJenkinsPhrase } from './jenkinsPhrase';
import { parseGradlePhrase } from './gradlePhrase';
import { parseSbtPhrase } from './sbtPhrase';
import { parseEditorconfigPhrase } from './editorconfigPhrase';
import { parsePyprojectPhrase } from './pyprojectPhrase';
import { parseTsconfigPhrase } from './tsconfigPhrase';
import { parseTokenPhrase } from './tokenPhrase';
import type { NumberBase } from './convertPure';
import type { FileFormatConversionKind } from './fileFormatPure';
import { isUsableNoteText } from './notes';
import { parsePackagePhrase } from './packagePhrase';
import {
  isPlaceholderArg,
  ownValue,
  parseNumber,
  parseTabTarget,
} from './parserHelpers';
import { parsePendingConfirmPhrase } from './pendingConfirmPhrase';
import { parseReadingPhrase } from './readingPhrase';
import { parseSearchPhrase } from './searchPhrase';
import { parseSelectionPhrase } from './selectionPhrase';
import { parseSettingsPhrase } from './settingsPhrase';
import { parseHindiSnippetPhrase, parseSnippetPhrase } from './snippetPhrase';
import { parseSummaryPhrase } from './summaryPhrase';
import { parseTabPhrase } from './tabPhrase';
import { parseHindiTaskPhrase } from './taskPhrase';
import { parseTerminalPhrase } from './terminalPhrase';
import { parseTestRunnerPhrase } from './testRunnerPhrase';
import { parseWorkspaceSearchPhrase } from './workspaceSearchPhrase';
import { parseJsonNavPhrase } from './jsonNavPhrase';
import type { AppTemplateId } from './appTemplates';

export { parseCondition, parseNumber } from './parserHelpers';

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
  | { type: 'dictate'; text: string; spell?: boolean }
  | { type: 'setDictationSpellMode'; enabled: boolean }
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
  | { type: 'gitStashList'; countOnly?: boolean; language?: 'hi' | 'en' }
  | { type: 'gitStashShow'; index: number; language?: 'hi' | 'en' }
  | { type: 'gitStashRefused'; action: StashMutation; language?: 'hi' | 'en' }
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
  | { type: 'readHover'; language?: 'hi' | 'en' }
  | { type: 'goToDefinition'; name?: string; language?: 'hi' | 'en' }
  | { type: 'peekDefinition'; name?: string; language?: 'hi' | 'en' }
  | { type: 'findReferences'; name?: string; language?: 'hi' | 'en' }
  | { type: 'goToMatchingBracket'; language?: 'hi' | 'en' }
  | { type: 'selectInsidePair'; pair: RequestedPair; language?: 'hi' | 'en' }
  | { type: 'selectIncludingPair'; pair: RequestedPair; language?: 'hi' | 'en' }
  | { type: 'expandSelection'; language?: 'hi' | 'en' }
  | { type: 'shrinkSelection'; language?: 'hi' | 'en' }
  | { type: 'readParagraph'; direction: DocDirection; language?: 'hi' | 'en' }
  | { type: 'readSentence'; direction: DocDirection; language?: 'hi' | 'en' }
  | { type: 'documentStats'; language?: 'hi' | 'en' }
  | { type: 'csvStats'; language?: 'hi' | 'en' }
  | { type: 'readCsvRow'; direction: CsvDirection; language?: 'hi' | 'en' }
  | { type: 'goToCsvRow'; row: number; language?: 'hi' | 'en' }
  | { type: 'readCsvColumn'; name: string; language?: 'hi' | 'en' }
  | {
      type: 'findCsvRow';
      column: string;
      value: string;
      language?: 'hi' | 'en';
    }
  | { type: 'listImports'; language?: 'hi' | 'en' }
  | { type: 'goToImport'; name?: string; language?: 'hi' | 'en' }
  | { type: 'checkUnusedImports'; language?: 'hi' | 'en' }
  | { type: 'fileIndentationInfo'; language?: 'hi' | 'en' }
  | { type: 'fileLineEndingsInfo'; language?: 'hi' | 'en' }
  | { type: 'fileInfo'; language?: 'hi' | 'en' }
  | {
      type: 'convertFileFormat';
      conversion: FileFormatConversionKind;
      language?: 'hi' | 'en';
    }
  | { type: 'confirmFileFormatConversion'; language?: 'hi' | 'en' }
  | { type: 'cancelFileFormatConversion'; language?: 'hi' | 'en' }
  | { type: 'compareWithClipboard'; language?: 'hi' | 'en' }
  | { type: 'compareWithOpenFile'; name: string; language?: 'hi' | 'en' }
  | {
      type: 'stepDifference';
      direction: 'next' | 'previous';
      language?: 'hi' | 'en';
    }
  | { type: 'explainRegex'; pattern?: string; language?: 'hi' | 'en' }
  | {
      type: 'testRegex';
      pattern?: string;
      sample: string;
      language?: 'hi' | 'en';
    }
  | { type: 'colourAtCursor'; language?: 'hi' | 'en' }
  | {
      type: 'colourContrast';
      against: 'white' | 'black';
      language?: 'hi' | 'en';
    }
  | {
      type: 'colourContrastBetween';
      first: string;
      second: string;
      language?: 'hi' | 'en';
    }
  | { type: 'listColoursInFile'; language?: 'hi' | 'en' }
  | { type: 'explainVersionRange'; range?: string; language?: 'hi' | 'en' }
  | {
      type: 'checkVersionRange';
      version: string;
      range?: string;
      language?: 'hi' | 'en';
    }
  | { type: 'latestAllowedVersion'; range?: string; language?: 'hi' | 'en' }
  | { type: 'explainGoModule'; language?: 'hi' | 'en' }
  | { type: 'goVersionNeeded'; language?: 'hi' | 'en' }
  | { type: 'listGoDependencies'; language?: 'hi' | 'en' }
  | { type: 'explainCargoFile'; language?: 'hi' | 'en' }
  | { type: 'cargoVersionNeeded'; language?: 'hi' | 'en' }
  | { type: 'listRustDependencies'; language?: 'hi' | 'en' }
  | { type: 'nodeVersionNeeded'; language?: 'hi' | 'en' }
  | { type: 'runtimeVersionsNeeded'; language?: 'hi' | 'en' }
  | { type: 'pinnedPythonVersion'; language?: 'hi' | 'en' }
  | { type: 'explainMakefile'; language?: 'hi' | 'en' }
  | { type: 'listMakefileTargets'; language?: 'hi' | 'en' }
  | { type: 'explainMakefileTarget'; target?: string; language?: 'hi' | 'en' }
  | { type: 'explainBazel'; language?: 'hi' | 'en' }
  | { type: 'listBazelTargets'; language?: 'hi' | 'en' }
  | { type: 'bazelTargetDeps'; target?: string; language?: 'hi' | 'en' }
  | { type: 'explainCMake'; language?: 'hi' | 'en' }
  | { type: 'listCMakeTargets'; language?: 'hi' | 'en' }
  | { type: 'cmakeTargetLinks'; target?: string; language?: 'hi' | 'en' }
  | { type: 'explainConanfile'; language?: 'hi' | 'en' }
  | { type: 'listConanDependencies'; language?: 'hi' | 'en' }
  | { type: 'explainVcpkgManifest'; language?: 'hi' | 'en' }
  | { type: 'explainMavenPom'; language?: 'hi' | 'en' }
  | { type: 'listMavenDependencies'; language?: 'hi' | 'en' }
  | { type: 'listMavenPlugins'; language?: 'hi' | 'en' }
  | { type: 'explainAirflowDag'; language?: 'hi' | 'en' }
  | { type: 'listAirflowDagTasks'; language?: 'hi' | 'en' }
  | {
      type: 'airflowTaskDependencies';
      task?: string;
      direction?: 'after' | 'before' | 'both';
      language?: 'hi' | 'en';
    }
  | { type: 'explainGitlabCi'; language?: 'hi' | 'en' }
  | { type: 'listGitlabJobs'; language?: 'hi' | 'en' }
  | { type: 'explainGitlabJob'; job?: string; language?: 'hi' | 'en' }
  | { type: 'explainPrecommitConfig'; language?: 'hi' | 'en' }
  | { type: 'listPrecommitHooks'; language?: 'hi' | 'en' }
  | { type: 'precommitHooksOnCommit'; language?: 'hi' | 'en' }
  | { type: 'explainCircleCi'; language?: 'hi' | 'en' }
  | { type: 'listCircleCiJobs'; language?: 'hi' | 'en' }
  | { type: 'explainCircleCiJob'; job?: string; language?: 'hi' | 'en' }
  | { type: 'explainAnsiblePlaybook'; language?: 'hi' | 'en' }
  | { type: 'listAnsibleTasks'; language?: 'hi' | 'en' }
  | { type: 'listAnsibleRoles'; language?: 'hi' | 'en' }
  | { type: 'explainDbtProject'; language?: 'hi' | 'en' }
  | { type: 'listDbtModels'; language?: 'hi' | 'en' }
  | { type: 'listDbtPackages'; language?: 'hi' | 'en' }
  | { type: 'explainJenkinsfile'; language?: 'hi' | 'en' }
  | { type: 'listJenkinsStages'; language?: 'hi' | 'en' }
  | { type: 'explainJenkinsStage'; stage?: string; language?: 'hi' | 'en' }
  | { type: 'explainAzurePipeline'; language?: 'hi' | 'en' }
  | { type: 'listAzureJobs'; language?: 'hi' | 'en' }
  | { type: 'explainAzureJob'; job?: string; language?: 'hi' | 'en' }
  | { type: 'explainGradle'; language?: 'hi' | 'en' }
  | { type: 'listGradleDependencies'; language?: 'hi' | 'en' }
  | { type: 'listGradleTasks'; language?: 'hi' | 'en' }
  | { type: 'explainSbt'; language?: 'hi' | 'en' }
  | { type: 'listSbtDependencies'; language?: 'hi' | 'en' }
  | { type: 'sbtScalaVersion'; language?: 'hi' | 'en' }
  | { type: 'explainPyproject'; language?: 'hi' | 'en' }
  | { type: 'pythonVersionNeeded'; language?: 'hi' | 'en' }
  | { type: 'listPythonDependencies'; language?: 'hi' | 'en' }
  | { type: 'explainTsconfig'; language?: 'hi' | 'en' }
  | { type: 'tsconfigStrict'; language?: 'hi' | 'en' }
  | { type: 'tsconfigTarget'; language?: 'hi' | 'en' }
  | { type: 'explainCron'; expression?: string; language?: 'hi' | 'en' }
  | { type: 'cronNextRuns'; expression?: string; language?: 'hi' | 'en' }
  | { type: 'explainSql'; language?: 'hi' | 'en' }
  | { type: 'sqlTables'; language?: 'hi' | 'en' }
  | { type: 'sqlDestructive'; language?: 'hi' | 'en' }
  | { type: 'listEnvKeys'; language?: 'hi' | 'en' }
  | { type: 'checkEnvKey'; key: string; language?: 'hi' | 'en' }
  | { type: 'compareEnvExample'; language?: 'hi' | 'en' }
  | { type: 'listEnvFiles'; language?: 'hi' | 'en' }
  | { type: 'envValuesRefused'; language?: 'hi' | 'en' }
  | { type: 'numberAtCursor'; to?: NumberBase; language?: 'hi' | 'en' }
  | {
      type: 'convertValue';
      value: string;
      from?: string;
      to: string;
      language?: 'hi' | 'en';
    }
  | { type: 'howManyBytes'; to?: string; language?: 'hi' | 'en' }
  | { type: 'timestampAtCursor'; value?: string; language?: 'hi' | 'en' }
  | { type: 'a11yAudit'; language?: 'hi' | 'en' }
  | { type: 'a11yNextIssue'; language?: 'hi' | 'en' }
  | { type: 'a11yStructure'; language?: 'hi' | 'en' }
  | { type: 'keybindingConflicts'; language?: 'hi' | 'en' }
  | { type: 'whichShortcutsConflict'; language?: 'hi' | 'en' }
  | { type: 'boundToKey'; key: string; language?: 'hi' | 'en' }
  | { type: 'shortcutFor'; action: string; language?: 'hi' | 'en' }
  | { type: 'listShortcuts'; category?: string; language?: 'hi' | 'en' }
  | { type: 'explainDockerfile'; language?: 'hi' | 'en' }
  | { type: 'dockerBaseImage'; language?: 'hi' | 'en' }
  | { type: 'dockerPorts'; language?: 'hi' | 'en' }
  | { type: 'checkDockerfile'; language?: 'hi' | 'en' }
  | { type: 'explainWorkflow'; language?: 'hi' | 'en' }
  | { type: 'workflowJobs'; language?: 'hi' | 'en' }
  | { type: 'workflowTriggers'; language?: 'hi' | 'en' }
  | { type: 'coverageSummary'; language?: 'hi' | 'en' }
  | { type: 'coverageThisFile'; language?: 'hi' | 'en' }
  | { type: 'coverageNoFiles'; language?: 'hi' | 'en' }
  | { type: 'testResultsFileSummary'; language?: 'hi' | 'en' }
  | { type: 'testResultsFileFailures'; language?: 'hi' | 'en' }
  | { type: 'testResultsFileSlowest'; language?: 'hi' | 'en' }
  | { type: 'licenseSummary'; language?: 'hi' | 'en' }
  | { type: 'dependencyLicenses'; language?: 'hi' | 'en' }
  | { type: 'gitignoreCheck'; target?: string; language?: 'hi' | 'en' }
  | { type: 'gitignoreSummary'; language?: 'hi' | 'en' }
  | { type: 'gitignoreTrackedSecrets'; language?: 'hi' | 'en' }
  | { type: 'gitattributesFile'; language?: 'hi' | 'en' }
  | { type: 'gitattributesExplain'; language?: 'hi' | 'en' }
  | { type: 'gitattributesLfs'; language?: 'hi' | 'en' }
  | { type: 'codeownersWhoOwns'; language?: 'hi' | 'en' }
  | { type: 'codeownersListOwners'; language?: 'hi' | 'en' }
  | { type: 'codeownersExplain'; language?: 'hi' | 'en' }
  | { type: 'explainEditorconfig'; language?: 'hi' | 'en' }
  | { type: 'editorconfigRulesForFile'; language?: 'hi' | 'en' }
  | { type: 'editorconfigIndent'; language?: 'hi' | 'en' }
  | { type: 'issueTemplatesList'; language?: 'hi' | 'en' }
  | { type: 'issueTemplateAsk'; name?: string; language?: 'hi' | 'en' }
  | { type: 'pullRequestTemplateAsk'; language?: 'hi' | 'en' }
  | { type: 'mdCheckLinks'; language?: 'hi' | 'en' }
  | { type: 'mdNextBrokenLink'; language?: 'hi' | 'en' }
  | { type: 'changelogLatest'; language?: 'hi' | 'en' }
  | { type: 'changelogVersion'; version: string; language?: 'hi' | 'en' }
  | { type: 'changelogVersions'; language?: 'hi' | 'en' }
  | { type: 'terraformExplain'; language?: 'hi' | 'en' }
  | { type: 'terraformListResources'; language?: 'hi' | 'en' }
  | { type: 'terraformVariables'; language?: 'hi' | 'en' }
  | { type: 'pulumiExplain'; language?: 'hi' | 'en' }
  | { type: 'pulumiListStacks'; language?: 'hi' | 'en' }
  | { type: 'pulumiConfig'; language?: 'hi' | 'en' }
  | { type: 'packerExplain'; language?: 'hi' | 'en' }
  | { type: 'packerListProvisioners'; language?: 'hi' | 'en' }
  | { type: 'packerVariables'; language?: 'hi' | 'en' }
  | { type: 'k8sExplain'; language?: 'hi' | 'en' }
  | { type: 'k8sContainers'; language?: 'hi' | 'en' }
  | { type: 'k8sListResources'; language?: 'hi' | 'en' }
  | { type: 'helmExplain'; language?: 'hi' | 'en' }
  | { type: 'helmValues'; language?: 'hi' | 'en' }
  | { type: 'helmTemplates'; language?: 'hi' | 'en' }
  | { type: 'kustomizeExplain'; language?: 'hi' | 'en' }
  | { type: 'kustomizeImages'; language?: 'hi' | 'en' }
  | { type: 'kustomizePatches'; language?: 'hi' | 'en' }
  | { type: 'skaffoldExplain'; language?: 'hi' | 'en' }
  | { type: 'skaffoldArtifacts'; language?: 'hi' | 'en' }
  | { type: 'skaffoldProfiles'; language?: 'hi' | 'en' }
  | { type: 'tiltExplain'; language?: 'hi' | 'en' }
  | { type: 'tiltImages'; language?: 'hi' | 'en' }
  | { type: 'tiltLocalResources'; language?: 'hi' | 'en' }
  | { type: 'daggerExplain'; language?: 'hi' | 'en' }
  | { type: 'daggerFunctions'; language?: 'hi' | 'en' }
  | { type: 'daggerDependencies'; language?: 'hi' | 'en' }
  | { type: 'intentRepair'; garbled: string; language?: 'hi' | 'en' }
  | { type: 'intentRepairMishearings'; language?: 'hi' | 'en' }
  | { type: 'intentRepairExplain'; language?: 'hi' | 'en' }
  | {
      type: 'listenBudgetSummary';
      budgetSeconds: number;
      defaulted?: boolean;
      language?: 'hi' | 'en';
    }
  | { type: 'listenBudgetContinue'; language?: 'hi' | 'en' }
  | {
      type: 'listenBudgetTime';
      scope: 'file' | 'selection' | 'auto';
      language?: 'hi' | 'en';
    }
  | { type: 'workflowPlan'; goal: string; language?: 'hi' | 'en' }
  | { type: 'workflowList'; language?: 'hi' | 'en' }
  | { type: 'complexityFile'; language?: 'hi' | 'en' }
  | { type: 'complexityWorst'; language?: 'hi' | 'en' }
  | { type: 'complexityList'; language?: 'hi' | 'en' }
  | { type: 'apiSurface'; language?: 'hi' | 'en' }
  | { type: 'apiExportedFunctions'; language?: 'hi' | 'en' }
  | { type: 'apiDefaultExport'; language?: 'hi' | 'en' }
  | { type: 'testGapList'; language?: 'hi' | 'en' }
  | { type: 'testGapShare'; language?: 'hi' | 'en' }
  | { type: 'testGapOrphans'; language?: 'hi' | 'en' }
  | { type: 'envUsageUsed'; language?: 'hi' | 'en' }
  | { type: 'envUsageMissing'; language?: 'hi' | 'en' }
  | { type: 'envUsageUnused'; language?: 'hi' | 'en' }
  | { type: 'hotFiles'; language?: 'hi' | 'en' }
  | { type: 'hotFolders'; language?: 'hi' | 'en' }
  | { type: 'coChangeFiles'; language?: 'hi' | 'en' }
  | { type: 'testNamesOutline'; language?: 'hi' | 'en' }
  | { type: 'testNamesCount'; language?: 'hi' | 'en' }
  | { type: 'testNamesFlags'; language?: 'hi' | 'en' }
  | { type: 'whatsNewTour'; language?: 'hi' | 'en' }
  | { type: 'whatsNewArea'; area: string; language?: 'hi' | 'en' }
  | { type: 'surpriseCommand'; language?: 'hi' | 'en' }
  | { type: 'lockHealthExplain'; language?: 'hi' | 'en' }
  | { type: 'lockHealthDuplicates'; language?: 'hi' | 'en' }
  | { type: 'lockHealthScripts'; language?: 'hi' | 'en' }
  | {
      type: 'workflowCapabilities';
      goal?: string;
      language?: 'hi' | 'en';
    }
  | {
      type: 'errorMemoryCheck';
      message?: string;
      language?: 'hi' | 'en';
    }
  | { type: 'errorMemoryFrequent'; language?: 'hi' | 'en' }
  | { type: 'errorMemoryForget'; language?: 'hi' | 'en' }
  | {
      type: 'errorMemoryRemember';
      message: string;
      language?: 'hi' | 'en';
    }
  | { type: 'errorMemoryFix'; note: string; language?: 'hi' | 'en' }
  | { type: 'diffRiskReview'; language?: 'hi' | 'en' }
  | { type: 'diffRiskFlags'; language?: 'hi' | 'en' }
  | { type: 'diffRiskBiggest'; language?: 'hi' | 'en' }
  | { type: 'whereWasI'; language?: 'hi' | 'en' }
  | { type: 'openRightNow'; language?: 'hi' | 'en' }
  | { type: 'needsAttention'; language?: 'hi' | 'en' }
  | { type: 'releaseNotesDraft'; language?: 'hi' | 'en' }
  | { type: 'releaseNotesFeatures'; language?: 'hi' | 'en' }
  | { type: 'releaseNotesBreaking'; language?: 'hi' | 'en' }
  | { type: 'nixExplain'; language?: 'hi' | 'en' }
  | { type: 'nixShellPackages'; language?: 'hi' | 'en' }
  | { type: 'nixFlakeInputs'; language?: 'hi' | 'en' }
  | { type: 'explainVagrantfile'; language?: 'hi' | 'en' }
  | { type: 'vagrantPorts'; language?: 'hi' | 'en' }
  | { type: 'vagrantProvisioners'; language?: 'hi' | 'en' }
  | { type: 'explainDenoConfig'; language?: 'hi' | 'en' }
  | { type: 'listDenoTasks'; language?: 'hi' | 'en' }
  | { type: 'denoImports'; language?: 'hi' | 'en' }
  | { type: 'identifyToken'; language?: 'hi' | 'en' }
  | {
      type: 'gitBlame';
      scope: 'line' | 'function';
      when?: boolean;
      language?: 'hi' | 'en';
    }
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
  | { type: 'searchWorkspace'; text: string; language?: 'hi' | 'en' }
  | {
      type: 'goToSearchResult';
      number?: number;
      edge?: 'first' | 'last';
      language?: 'hi' | 'en';
    }
  | { type: 'nextSearchResult'; language?: 'hi' | 'en' }
  | { type: 'prevSearchResult'; language?: 'hi' | 'en' }
  | { type: 'listDataKeys'; language?: 'hi' | 'en' }
  | { type: 'goToDataKey'; name: string; language?: 'hi' | 'en' }
  | { type: 'dataKeyValue'; name?: string; language?: 'hi' | 'en' }
  | { type: 'dataWhereAmI'; language?: 'hi' | 'en' }
  | { type: 'nextDataKey'; language?: 'hi' | 'en' }
  | { type: 'prevDataKey'; language?: 'hi' | 'en' }
  | { type: 'replace'; from: string; to: string; scope: 'file' | 'workspace' }
  | { type: 'confirmReplace' }
  | { type: 'cancelReplace' }
  | { type: 'selectLines'; direction: 'next' | 'previous'; count: number }
  | { type: 'selectOccurrences'; text?: string }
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
  | { type: 'setLargeText'; on: boolean }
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
  | { type: 'addCursor'; direction: 'above' | 'below' }
  | { type: 'cursorCount' }
  | { type: 'collapseCursors' }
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
  | {
      type: 'foldCode';
      scope: 'function' | 'block' | 'all' | 'here';
      name?: string;
      language?: 'hi' | 'en';
    }
  | {
      type: 'unfoldCode';
      scope: 'function' | 'block' | 'all' | 'here';
      name?: string;
      language?: 'hi' | 'en';
    }
  | { type: 'toggleFold'; language?: 'hi' | 'en' }
  | { type: 'listFoldedRegions'; language?: 'hi' | 'en' }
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
  'स्टैश की सूची': { type: 'gitStashList', language: 'hi' },
  'स्टैश दिखाओ': { type: 'gitStashList', language: 'hi' },
  'क्या स्टैश है': { type: 'gitStashList', language: 'hi' },
  'पिछले कमिट दिखाओ': { type: 'gitLastCommits' },
  'आखिरी कमिट दिखाओ': { type: 'gitLastCommits' },
  // Git blame (asked in Hindi, answered in Hindi)
  'यह लाइन किसने लिखी': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'इस लाइन को किसने लिखा': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'लाइन किसने लिखी': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'इस लाइन का ब्लेम बताओ': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'ब्लेम बताओ': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'यह लाइन कब बदली': {
    type: 'gitBlame',
    scope: 'line',
    when: true,
    language: 'hi',
  },
  'इस लाइन को आखिरी बार कब बदला गया': {
    type: 'gitBlame',
    scope: 'line',
    when: true,
    language: 'hi',
  },
  'यह फंक्शन किसने लिखा': {
    type: 'gitBlame',
    scope: 'function',
    language: 'hi',
  },
  'इस फंक्शन को किसने लिखा': {
    type: 'gitBlame',
    scope: 'function',
    language: 'hi',
  },
  'इस फंक्शन का ब्लेम बताओ': {
    type: 'gitBlame',
    scope: 'function',
    language: 'hi',
  },
  'यह फंक्शन कब बदला': {
    type: 'gitBlame',
    scope: 'function',
    when: true,
    language: 'hi',
  },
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
  // Hover / definition / references (spoken F12 / Shift+F12 / Alt+F12)
  'होवर बताओ': { type: 'readHover', language: 'hi' },
  'होवर सुनाओ': { type: 'readHover', language: 'hi' },
  'इसका टाइप बताओ': { type: 'readHover', language: 'hi' },
  'टाइप बताओ': { type: 'readHover', language: 'hi' },
  'डेफिनिशन पर जाओ': { type: 'goToDefinition', language: 'hi' },
  'परिभाषा पर जाओ': { type: 'goToDefinition', language: 'hi' },
  'रेफरेंस दिखाओ': { type: 'findReferences', language: 'hi' },
  'रेफरेंस बताओ': { type: 'findReferences', language: 'hi' },
  'सारे रेफरेंस दिखाओ': { type: 'findReferences', language: 'hi' },
  'डेफिनिशन की झलक दिखाओ': { type: 'peekDefinition', language: 'hi' },
  'डेफिनिशन की झलक': { type: 'peekDefinition', language: 'hi' },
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
  // Multi-cursor (add above/below, bare occurrences, count, collapse)
  'ऊपर कर्सर जोड़ो': { type: 'addCursor', direction: 'above' },
  'एक कर्सर ऊपर जोड़ो': { type: 'addCursor', direction: 'above' },
  'ऊपर एक और कर्सर जोड़ो': { type: 'addCursor', direction: 'above' },
  'नीचे कर्सर जोड़ो': { type: 'addCursor', direction: 'below' },
  'एक कर्सर नीचे जोड़ो': { type: 'addCursor', direction: 'below' },
  'नीचे एक और कर्सर जोड़ो': { type: 'addCursor', direction: 'below' },
  'सभी ऑकरेंस चुनो': { type: 'selectOccurrences' },
  'सारे ऑकरेंस चुनो': { type: 'selectOccurrences' },
  'इस शब्द के सभी ऑकरेंस चुनो': { type: 'selectOccurrences' },
  'कितने कर्सर हैं': { type: 'cursorCount' },
  'कर्सर कितने हैं': { type: 'cursorCount' },
  'कर्सर गिनो': { type: 'cursorCount' },
  'कर्सर एक करो': { type: 'collapseCursors' },
  'एक ही कर्सर रखो': { type: 'collapseCursors' },
  'बाकी कर्सर हटाओ': { type: 'collapseCursors' },
  'अतिरिक्त कर्सर हटाओ': { type: 'collapseCursors' },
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
  // Multi-cursor (add above/below, bare occurrences, count, collapse)
  'upar cursor jodo': { type: 'addCursor', direction: 'above' },
  'ek cursor upar jodo': { type: 'addCursor', direction: 'above' },
  'upar ek aur cursor jodo': { type: 'addCursor', direction: 'above' },
  'neeche cursor jodo': { type: 'addCursor', direction: 'below' },
  'ek cursor neeche jodo': { type: 'addCursor', direction: 'below' },
  'neeche ek aur cursor jodo': { type: 'addCursor', direction: 'below' },
  'saare occurrences chuno': { type: 'selectOccurrences' },
  'sab occurrences chuno': { type: 'selectOccurrences' },
  'is shabd ke saare occurrences chuno': { type: 'selectOccurrences' },
  'kitne cursor hain': { type: 'cursorCount' },
  'cursor kitne hain': { type: 'cursorCount' },
  'cursor gino': { type: 'cursorCount' },
  'cursor ek karo': { type: 'collapseCursors' },
  'ek hi cursor rakho': { type: 'collapseCursors' },
  'baaki cursor hatao': { type: 'collapseCursors' },
  'extra cursor hatao': { type: 'collapseCursors' },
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
  'stash ki soochi': { type: 'gitStashList', language: 'hi' },
  'stash dikhao': { type: 'gitStashList', language: 'hi' },
  'kya stash hai': { type: 'gitStashList', language: 'hi' },
  'pichhle commit dikhao': { type: 'gitLastCommits' },
  'aakhiri commit dikhao': { type: 'gitLastCommits' },
  // Git blame (transliterated twins of the Devanagari entries;
  // blamePhrase.ts carries the same phrases for the early route)
  'yeh line kisne likhi': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'is line ko kisne likha': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'line kisne likhi': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'is line ka blame batao': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'blame batao': { type: 'gitBlame', scope: 'line', language: 'hi' },
  'yeh line kab badli': {
    type: 'gitBlame',
    scope: 'line',
    when: true,
    language: 'hi',
  },
  'is line ko aakhiri baar kab badla gaya': {
    type: 'gitBlame',
    scope: 'line',
    when: true,
    language: 'hi',
  },
  'yeh function kisne likha': {
    type: 'gitBlame',
    scope: 'function',
    language: 'hi',
  },
  'is function ko kisne likha': {
    type: 'gitBlame',
    scope: 'function',
    language: 'hi',
  },
  'is function ka blame batao': {
    type: 'gitBlame',
    scope: 'function',
    language: 'hi',
  },
  'yeh function kab badla': {
    type: 'gitBlame',
    scope: 'function',
    when: true,
    language: 'hi',
  },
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
  // Hover / definition / references (spoken F12 / Shift+F12 / Alt+F12)
  'hover batao': { type: 'readHover', language: 'hi' },
  'hover sunao': { type: 'readHover', language: 'hi' },
  'iska type batao': { type: 'readHover', language: 'hi' },
  'definition par jao': { type: 'goToDefinition', language: 'hi' },
  'paribhasha par jao': { type: 'goToDefinition', language: 'hi' },
  'references dikhao': { type: 'findReferences', language: 'hi' },
  'references batao': { type: 'findReferences', language: 'hi' },
  'saare references dikhao': { type: 'findReferences', language: 'hi' },
  'definition ki jhalak dikhao': { type: 'peekDefinition', language: 'hi' },
  'definition ki jhalak': { type: 'peekDefinition', language: 'hi' },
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
  // Multi-cursor (add above/below, bare occurrences, count, collapse)
  'upar cursor jodo': { type: 'addCursor', direction: 'above' },
  'ek cursor upar jodo': { type: 'addCursor', direction: 'above' },
  'upar ek aur cursor jodo': { type: 'addCursor', direction: 'above' },
  'neeche cursor jodo': { type: 'addCursor', direction: 'below' },
  'ek cursor neeche jodo': { type: 'addCursor', direction: 'below' },
  'neeche ek aur cursor jodo': { type: 'addCursor', direction: 'below' },
  'saare occurrences chuno': { type: 'selectOccurrences' },
  'sab occurrences chuno': { type: 'selectOccurrences' },
  'is shabd ke saare occurrences chuno': { type: 'selectOccurrences' },
  'kitne cursor hain': { type: 'cursorCount' },
  'cursor kitne hain': { type: 'cursorCount' },
  'cursor gino': { type: 'cursorCount' },
  'cursor ek karo': { type: 'collapseCursors' },
  'ek hi cursor rakho': { type: 'collapseCursors' },
  'baaki cursor hatao': { type: 'collapseCursors' },
  'extra cursor hatao': { type: 'collapseCursors' },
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

function parseVoiceCommandInner(input: string, macros: MacroLike[] = []): Intent {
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
    text === 'list commands' ||
    text === 'list all commands' ||
    text === 'what commands are there' ||
    text === 'how do i use this' ||
    text === 'मदद' ||
    text === 'madad'
  ) {
    return { type: 'help' };
  }
  if (
    text === 'getting started' ||
    text === 'welcome' ||
    text === 'welcome tour' ||
    text === 'replay welcome' ||
    text === 'show welcome' ||
    text === 'how do i start'
  ) {
    return { type: 'welcome' };
  }
  if (text === 'read characters' || text === 'read the characters') {
    return { type: 'readCharacters' };
  }
  const helpTopicMatch = /^help (?:with|on|for) (.+)$/.exec(text);
  if (helpTopicMatch) {
    return { type: 'help', topic: helpTopicMatch[1].trim() };
  }

  // Keybinding conflict reader (check my keybindings for
  // conflicts / which shortcuts conflict / what is bound to
  // ctrl alt space) — right after help and before the
  // shortcut reader, so conflict wording reaches the
  // conflict check while "what is the shortcut for save",
  // "list shortcuts for editing", "read my settings" and
  // "help with shortcuts" keep their intents; phrases in
  // keyConflictsPhrase.ts, analysis in keyConflictsPure.ts.
  // Read-only: it never edits a keybinding.
  const keyConflictsIntent = parseKeyConflictsPhrase(text, raw);
  if (keyConflictsIntent) {
    return keyConflictsIntent;
  }

  // Keyboard shortcut reader (what is the shortcut for save / list
  // shortcuts for editing / save ka shortcut kya hai) — right after
  // help, before code generation can read "comment karne ka
  // shortcut batao" as a comment to write. Every phrase carries
  // "shortcut", so "help with shortcuts" stays help above and
  // "read my settings" stays settings; phrases in keysPhrase.ts,
  // table in keysPure.ts.
  const keysIntent = parseKeysPhrase(text, raw);
  if (keysIntent) {
    return keysIntent;
  }

  // Test coverage reader (what is the test coverage / coverage of
  // this file / which files have no coverage) — every phrase
  // carries "coverage", so "run tests" and "test summary history"
  // stay with the test runner; phrases in coveragePhrase.ts,
  // parsers in coveragePure.ts. It only reads an existing report.
  const coverageIntent = parseCoveragePhrase(text, raw);
  if (coverageIntent) {
    return coverageIntent;
  }

  // Test-results triage reader (explain these test results /
  // how did the tests do / what tests failed in the results
  // file / what were the slowest tests) — exact phrases in
  // testResultsFilePhrase.ts, parsers in
  // testResultsFilePure.ts, right after coverage and well
  // before the ask-codebase catch-all. The bare terminal
  // phrases ("which tests failed", "test results") and the
  // test runner ("run tests", "test summary history") keep
  // their intents; this only reads a results file on disk.
  const testResultsFileIntent = parseTestResultsFilePhrase(text, raw);
  if (testResultsFileIntent) {
    return testResultsFileIntent;
  }

  // Git stash reader (list stashes / how many stashes / what is
  // in stash 0) — every phrase carries "stash", so "git status",
  // "last commits" and "list branches" keep their intents, and
  // apply/pop/drop asks are claimed only to be refused aloud.
  // Read-only: phrases in stashPhrase.ts, parsers in stashPure.ts.
  const stashIntent = parseStashPhrase(text, raw);
  if (stashIntent) {
    return stashIntent;
  }
  // License reader (what license is this project / explain this
  // license / what licenses do my dependencies use) — every phrase
  // carries "license", so "project summary" and "list
  // dependencies" keep their intents; phrases in
  // licensePhrase.ts, fingerprints in licensePure.ts. It only
  // reads local files and never checks the network.
  const licenseIntent = parseLicensePhrase(text, raw);
  if (licenseIntent) {
    return licenseIntent;
  }
  // Gitignore checker (is this file ignored / is .env ignored /
  // would node_modules be committed / what does gitignore cover /
  // is anything secret tracked) — every phrase carries "ignored",
  // "gitignore", "be committed" or "secret tracked", so "list env
  // files", "is database_url set" and "git status" keep their
  // intents; phrases in gitignorePhrase.ts, matcher in
  // gitignorePure.ts. Read-only: it never edits .gitignore.
  const gitignoreIntent = parseGitignorePhrase(text, raw);
  if (gitignoreIntent) {
    return gitignoreIntent;
  }
  // .gitattributes reader (how does git treat this file / explain
  // the gitattributes file / which files use git lfs) — exact
  // phrases carrying "attributes", "gitattributes", "lfs" or
  // "git treat", right after gitignore and well before the
  // ask-codebase catch-all, so "is this file ignored", "explain
  // this file" and "is this file binary" keep their intents;
  // phrases in gitattributesPhrase.ts, matcher in
  // gitattributesPure.ts. Read-only: git is never run.
  const gitattributesIntent = parseGitattributesPhrase(text, raw);
  if (gitattributesIntent) {
    return gitattributesIntent;
  }
  // CODEOWNERS reader (who owns this file / list code owners /
  // explain the codeowners file) — exact phrases carrying "own",
  // "owner" or "codeowners", before blame so ownership is never
  // authorship: "who wrote this line", "who owns this repo",
  // "list contributors" and "explain this file" keep their
  // intents; phrases in codeownersPhrase.ts, matcher in
  // codeownersPure.ts. Read-only and offline.
  const codeownersIntent = parseCodeownersPhrase(text, raw);
  if (codeownersIntent) {
    return codeownersIntent;
  }
  // Issue / pull request template reader (what issue templates
  // does this repo have / what does the bug report template ask
  // / what does the pull request template ask) — exact phrases
  // naming a template, before the ask-codebase catch-all below
  // and the voice-GitHub phrases, so "create a pull request",
  // "review the pull request", "read the pull request",
  // "list issues" and "explain this file" keep their intents;
  // phrases in issueTemplatePhrase.ts, parsers in
  // issueTemplatePure.ts. Read-only and offline: it never
  // submits anything.
  const issueTemplateIntent = parseIssueTemplatePhrase(text, raw);
  if (issueTemplateIntent) {
    return issueTemplateIntent;
  }
  // Markdown link checker (check links in this file / are there
  // broken links / next broken link) — every phrase carries
  // "link" plus a checking or broken word, so "list links" and
  // "read the links" (the page preview), "list headings" and
  // workspace search keep their intents; phrases in
  // mdLinksPhrase.ts, checker in mdLinksPure.ts. Offline only:
  // external links are counted, never fetched.
  const mdLinksIntent = parseMdLinksPhrase(text, raw);
  if (mdLinksIntent) {
    return mdLinksIntent;
  }
  // Changelog reader (read the changelog / what changed in the
  // latest version / what changed in version 1.2.0 / list
  // versions in the changelog) — exact phrases in
  // changelogPhrase.ts, parser in changelogPure.ts. Every phrase
  // names the changelog, the release notes, or a version whose
  // changes are asked for, so "read this file", "what changed"
  // and "what changed in this file" (git), "recent commits" and
  // "what version is this package" keep their intents.
  // Read-only and offline: it only reads a local changelog file.
  const changelogIntent = parseChangelogPhrase(text, raw);
  if (changelogIntent) {
    return changelogIntent;
  }
  // Terraform reader (explain this terraform / list terraform
  // resources / what variables does this terraform need) — exact
  // phrases in terraformPhrase.ts, scanner in terraformPure.ts.
  // Before the ask-codebase catch-all and the AI explain phrases,
  // so "what does this terraform do" is the static reader while
  // "explain this terraform with ai", "explain this dockerfile",
  // "explain this file" and "list variables" (the debugger) keep
  // their intents. Read-only: terraform is never run.
  const terraformIntent = parseTerraformPhrase(text, raw);
  if (terraformIntent) {
    return terraformIntent;
  }
  // Pulumi project reader (explain this pulumi project / list
  // pulumi stacks / what config does this pulumi project
  // need) — exact phrases in pulumiPhrase.ts, scanner in
  // pulumiPure.ts. Before the ask-codebase catch-all and the
  // AI explain phrases, so "what does this pulumi project do"
  // is the static reader while "explain this terraform",
  // "explain this file", "what keys are here" (JSON/YAML
  // navigation) and "explain this pulumi project with ai"
  // keep their intents. Read-only: pulumi is never run.
  const pulumiIntent = parsePulumiPhrase(text, raw);
  if (pulumiIntent) {
    return pulumiIntent;
  }
  // Packer template reader (explain this packer template /
  // list packer provisioners / what variables does this packer
  // template need) — exact phrases in packerPhrase.ts, scanner
  // in packerPure.ts. Before the ask-codebase catch-all and the
  // AI explain phrases, so "what does this packer template
  // build" is the static reader while "explain this packer
  // template with ai", "explain this terraform", "list vagrant
  // provisioners" and "explain this file" keep their intents.
  // Read-only: packer is never run and no image is built.
  const packerIntent = parsePackerPhrase(text, raw);
  if (packerIntent) {
    return packerIntent;
  }
  // Kubernetes manifest reader (explain this kubernetes manifest /
  // what containers does this run / list kubernetes resources) —
  // exact phrases in k8sPhrase.ts, scanner in k8sPure.ts. Before
  // the ask-codebase catch-all and the AI explain phrases, so
  // "what is in this manifest" is the static reader while
  // "explain this dockerfile", "explain this terraform",
  // "explain this file" and "what keys are here" (JSON/YAML
  // navigation) keep their intents. Read-only: kubectl is never
  // run and no cluster is contacted.
  const k8sIntent = parseK8sPhrase(text, raw);
  if (k8sIntent) {
    return k8sIntent;
  }
  // Helm chart reader (explain this helm chart / what values
  // does this chart take / what templates does this chart
  // have) — exact phrases in helmPhrase.ts, scanner in
  // helmPure.ts. After the Kubernetes phrases, so "explain
  // this manifest" stays Kubernetes, and before the
  // ask-codebase catch-all and the AI explain phrases, so
  // "explain this file" and "what keys are here" (JSON/YAML
  // navigation) keep their intents. Read-only: helm is never
  // run and templates are never rendered.
  const helmIntent = parseHelmPhrase(text, raw);
  if (helmIntent) {
    return helmIntent;
  }
  // Kustomize reader (explain this kustomization / what
  // images does this kustomization override / what patches
  // does this kustomization apply) — exact phrases in
  // kustomizePhrase.ts, scanner in kustomizePure.ts. After
  // the Kubernetes and Helm phrases, so "explain this
  // manifest" stays Kubernetes and "explain this helm chart"
  // stays Helm, and before the ask-codebase catch-all and
  // the AI explain phrases, so "explain this file" and "what
  // keys are here" (JSON/YAML navigation) keep their
  // intents. Read-only: kustomize and kubectl are never run
  // and nothing is rendered.
  const kustomizeIntent = parseKustomizePhrase(text, raw);
  if (kustomizeIntent) {
    return kustomizeIntent;
  }
  // Skaffold config reader (explain this skaffold config /
  // what artifacts does skaffold build / what profiles does
  // this skaffold config have) — exact phrases in
  // skaffoldPhrase.ts, scanner in skaffoldPure.ts. After the
  // Kubernetes, Helm and Kustomize phrases, so "explain this
  // manifest" stays Kubernetes, "explain this helm chart"
  // stays Helm and "explain this kustomization" stays
  // Kustomize, and before the ask-codebase catch-all and the
  // AI explain phrases, so "explain this file" and "what
  // keys are here" (JSON/YAML navigation) keep their
  // intents. Read-only: skaffold is never run and no cluster
  // is contacted.
  const skaffoldIntent = parseSkaffoldPhrase(text, raw);
  if (skaffoldIntent) {
    return skaffoldIntent;
  }
  // Dagger module reader (explain this dagger module / list
  // dagger functions / what dependencies does this dagger
  // module use) — exact phrases in daggerPhrase.ts, scanner
  // in daggerPure.ts. Before the ask-codebase catch-all and
  // the AI explain phrases, so "explain this dagger module"
  // is the static reader while "explain this dockerfile",
  // "explain this file", "list dependencies" (package voice)
  // and "what keys are here" (JSON/YAML navigation) keep
  // their intents. Read-only: dagger is never run and no
  // engine is started.
  const daggerIntent = parseDaggerPhrase(text, raw);
  if (daggerIntent) {
    return daggerIntent;
  }
  // ASR intent repair (repair this command reed this fail /
  // list common mishearings / how does command repair work)
  // — prefix-plus-argument and exact phrases in
  // intentRepairPhrase.ts, engine in intentRepairPure.ts.
  // Before the ask-codebase catch-all and the AI explain/fix
  // phrases, so a garbled transcript is repaired by speech,
  // while "repair this code", "suggest a fix", "explain this
  // file" and "what can you do" keep their intents. Repair
  // never executes the repaired command; it only speaks
  // what the user probably meant, with a warning when that
  // command is destructive.
  const intentRepairIntent = parseIntentRepairPhrase(text, raw);
  if (intentRepairIntent) {
    return intentRepairIntent;
  }
  // Listening-budget summariser (summarise this file in 30
  // seconds / continue the summary / how long will this take
  // to hear) — exact phrases in listenBudgetPhrase.ts,
  // extractive ranking in listenBudgetPure.ts. Before the
  // ask-codebase catch-all and the AI explain phrases, so a
  // timed summary is never a codebase question, while
  // "summarize this file", "explain this file", "project
  // summary" and "read file" keep their intents. Read-only
  // and offline: no AI is called.
  const listenBudgetIntent = parseListenBudgetPhrase(text, raw);
  if (listenBudgetIntent) {
    return listenBudgetIntent;
  }
  // Nix flake / shell reader (explain this flake / what packages
  // does this shell provide / list flake inputs) — exact phrases
  // in nixPhrase.ts, scanner in nixPure.ts. Before the
  // ask-codebase catch-all and the AI explain phrases, so "what
  // does this flake do" is the static reader while "explain this
  // file", "list dependencies" (package voice), "explain this
  // terraform" and "explain this flake with ai" keep their
  // intents. Read-only: nix is never run and nothing is
  // evaluated or fetched.
  const nixIntent = parseNixPhrase(text, raw);
  if (nixIntent) {
    return nixIntent;
  }
  // Vagrantfile reader (explain this vagrantfile / what ports
  // does this vagrant box forward / what provisioners does
  // this vagrantfile run) — exact phrases in vagrantPhrase.ts,
  // scanner in vagrantPure.ts. Before the ask-codebase
  // catch-all and the AI explain phrases, so "what does this
  // vagrantfile do" is the static reader while "what ports
  // does this expose" (docker), "explain this playbook"
  // (ansible), "explain this terraform" and "explain this
  // file" keep their intents. Read-only: vagrant is never run
  // and no box is downloaded.
  const vagrantIntent = parseVagrantPhrase(text, raw);
  if (vagrantIntent) {
    return vagrantIntent;
  }
  // Deno config reader (explain this deno config / list deno
  // tasks / what imports does this deno project map) — exact
  // phrases in denoPhrase.ts, scanner in denoPure.ts. Before
  // the ask-codebase catch-all and the AI explain phrases, so
  // "what does this deno config do" is the static reader while
  // "list tasks" (tasks voice), "list scripts" (package.json),
  // "list imports", "explain this file" and "what keys are
  // here" (JSON/YAML navigation) keep their intents. Read-only:
  // deno is never run and nothing is fetched.
  const denoIntent = parseDenoPhrase(text, raw);
  if (denoIntent) {
    return denoIntent;
  }
  // Tiltfile reader (explain this tiltfile / what images
  // does tilt build / what local resources does this
  // tiltfile define) — exact phrases in tiltPhrase.ts,
  // scanner in tiltPure.ts. After the Bazel, Kubernetes,
  // Helm and Kustomize phrases, so their neighbours keep
  // their intents, and before the ask-codebase catch-all
  // and the AI explain phrases, so "explain this file"
  // keeps its intent. Read-only: tilt is never run and no
  // cluster is contacted.
  const tiltIntent = parseTiltPhrase(text, raw);
  if (tiltIntent) {
    return tiltIntent;
  }
  // Capability-aware workflow planner (plan how to fix this
  // error / list workflows / what am i missing for this
  // workflow) — plan-shaped phrases in workflowPlanPhrase.ts,
  // catalogue in workflowPlanPure.ts. Before the ask-codebase
  // catch-all, so a plan request is never a codebase
  // question, while the app builder ("build me a login
  // page") and the pair programmer ("ask the codebase where
  // is login") keep their intents. The planner only plans:
  // it never executes a step.
  const workflowPlanIntent = parseWorkflowPlanPhrase(text, raw);
  if (workflowPlanIntent) {
    return workflowPlanIntent;
  }
  // Code complexity reader (how complex is this file / what
  // is the most complex function here / list complex
  // functions) — exact phrases in complexityPhrase.ts,
  // heuristic analyser in complexityPure.ts. Before the
  // ask-codebase catch-all and the AI explain phrases, so
  // "explain complexity of this file" is measured while
  // "explain this file", "explain this function", the
  // listening-budget summary and the workflow planner keep
  // their intents. Read-only: nothing is run or fetched.
  const complexityIntent = parseComplexityPhrase(text, raw);
  if (complexityIntent) {
    return complexityIntent;
  }
  // Public API surface reader (what does this module
  // export / list exported functions / what is the default
  // export) — exact phrases in apiSurfacePhrase.ts,
  // heuristic reader in apiSurfacePure.ts. Before the
  // ask-codebase catch-all, while "list imports", "explain
  // this file", "explain this function", the complexity
  // phrases and "list functions" / "file outline" keep
  // their intents. Read-only: nothing is run or followed.
  const apiSurfaceIntent = parseApiSurfacePhrase(text, raw);
  if (apiSurfaceIntent) {
    return apiSurfaceIntent;
  }
  // Test-gap finder (which files have no tests / how much
  // of this project has tests / are there orphan tests) —
  // exact phrases in testGapPhrase.ts, name-matching
  // analyser in testGapPure.ts. Before the ask-codebase
  // catch-all, while "what is the test coverage" and
  // "which files have no coverage" (coverage reader),
  // "run tests", "which tests failed" and the complexity
  // phrases keep their intents. Read-only: file names
  // only, nothing is run or read.
  const testGapIntent = parseTestGapPhrase(text, raw);
  if (testGapIntent) {
    return testGapIntent;
  }
  // Environment-variable usage reader (what environment
  // variables does this code use / which env vars are
  // missing from the example file / which documented env
  // vars are unused) — exact phrases in envUsagePhrase.ts,
  // names-only scanner in envUsagePure.ts. Before the
  // ask-codebase catch-all, while the safe env reader
  // ("list env keys", "compare env with env example"),
  // "explain this file" and workspace search keep their
  // intents. Names only: values are never read or spoken,
  // and a real .env is never opened.
  const envUsageIntent = parseEnvUsagePhrase(text, raw);
  if (envUsageIntent) {
    return envUsageIntent;
  }
  // Test-names outline reader (what tests are in this file
  // / how many tests are in this file / any skipped or
  // focused tests here) — exact phrases in
  // testNamesPhrase.ts, heuristic reader in
  // testNamesPure.ts. Before the ask-codebase catch-all,
  // while "run tests", "which tests failed", "which files
  // have no tests", "what is the test coverage", "file
  // outline" and "list functions" keep their intents.
  // Read-only: names in the open file, nothing is run.
  const testNamesIntent = parseTestNamesPhrase(text, raw);
  if (testNamesIntent) {
    return testNamesIntent;
  }
  // Dependency lockfile health reader (explain this
  // lockfile / what duplicate packages are there / which
  // packages run install scripts) — exact phrases in
  // lockHealthPhrase.ts, offline reader in
  // lockHealthPure.ts. Before the ask-codebase catch-all,
  // while "list dependencies" (package voice), the
  // package.json reader, "explain this version range"
  // (semver) and "explain this license" keep their
  // intents. Read-only: no network, no audit.
  const lockHealthIntent = parseLockHealthPhrase(text, raw);
  if (lockHealthIntent) {
    return lockHealthIntent;
  }
  // Error memory (have I seen this error before / what
  // errors keep coming back / forget remembered errors /
  // remember this error … / remember the fix was …) —
  // exact/prefix phrases in errorMemoryPhrase.ts, store in
  // errorMemoryPure.ts. Before the ask-codebase catch-all,
  // while "explain this error", "list errors" and error
  // navigation keep their intents. In-memory only.
  const errorMemoryIntent = parseErrorMemoryPhrase(text, raw);
  if (errorMemoryIntent) {
    return errorMemoryIntent;
  }
  // Diff risk review (review my changes for risks / is it
  // safe to commit / what risky things are in my changes /
  // which files changed the most) — exact phrases in
  // diffRiskPhrase.ts, analyser in diffRiskPure.ts. Before
  // the ask-codebase catch-all, while "git status", "what
  // changed", "diff summary", "review my changes" (hunk
  // walkthrough), compare-file, the workflow planner and
  // commit phrases keep their intents. Review only: never
  // commits, stages, or modifies anything.
  const diffRiskIntent = parseDiffRiskPhrase(text, raw);
  if (diffRiskIntent) {
    return diffRiskIntent;
  }
  // Where-was-I reorientation (where was i / catch me up /
  // what is open right now / what needs attention) — exact
  // phrases in whereWasIPhrase.ts, briefing in
  // whereWasIPure.ts. Before the ask-codebase catch-all, while
  // "where am i" (cursor), "session recap" / "what did i do",
  // "workspace summary", "git status" and "list tabs" keep
  // their intents. Read-only: changes nothing.
  const whereWasIIntent = parseWhereWasIPhrase(text, raw);
  if (whereWasIIntent) {
    return whereWasIIntent;
  }
  // Release-notes drafter (draft release notes / what
  // changed since the last release / what new features
  // since the last release / any breaking changes since
  // the last release) — exact phrases in
  // releaseNotesPhrase.ts, analyser in
  // releaseNotesPure.ts. Before the ask-codebase
  // catch-all, while the changelog reader ("read release
  // notes", "what changed in the latest version"), git
  // history ("last commits", "commit history") and the
  // workflow planner's ship-a-release goal keep their
  // intents. Draft only: never writes, tags, or pushes.
  const releaseNotesIntent = parseReleaseNotesPhrase(text, raw);
  if (releaseNotesIntent) {
    return releaseNotesIntent;
  }
  // Hot-files / churn reader (which files change the most /
  // which folders change the most / what files change
  // together) — exact phrases in hotFilesPhrase.ts, churn
  // analyser in hotFilesPure.ts. Before the ask-codebase
  // catch-all, while git history ("last commits", "commit
  // history"), diff risk ("which files changed the most",
  // the uncommitted diff), release notes and "workspace
  // summary" keep their intents. Read-only git log.
  const hotFilesIntent = parseHotFilesPhrase(text, raw);
  if (hotFilesIntent) {
    return hotFilesIntent;
  }
  // What's-new discoverability (what's new / what new
  // features are there / what can you do that is new for
  // testing / surprise me with a command) — exact/prefix
  // phrases in whatsNewPhrase.ts, curated catalogue in
  // whatsNewPure.ts. Before the ask-codebase catch-all,
  // while the changelog reader ("what's new in the latest
  // version"), release notes ("what new features since the
  // last release"), help ("what can you do", "help with
  // …") and the tutorial keep their intents. Read-only.
  const whatsNewIntent = parseWhatsNewPhrase(text, raw);
  if (whatsNewIntent) {
    return whatsNewIntent;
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
  // Phrases live in pendingConfirmPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const pendingConfirmIntent = parsePendingConfirmPhrase(text);
  if (pendingConfirmIntent) {
    return pendingConfirmIntent;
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
  // Makefile reader (explain this makefile / what targets does
  // this makefile have / what does the build target do) — static
  // parsing, make is never run, phrases in makefilePhrase.ts.
  // Before the ask-codebase "what does … do" catch-all below,
  // the Hindi tables, task phrases and the AI explain phrases; every phrase names the makefile or a target, so
  // neighbours ("run the build task", "list tasks", "explain
  // this file", "what does this function do") keep their intents.
  // EditorConfig reader (explain this editorconfig / what
  // formatting rules apply to this file / what indent does this
  // project use) — static parsing, nothing is applied, phrases in
  // editorconfigPhrase.ts. Before the ask-codebase catch-all
  // below, the Hindi tables, the file-format phrases and the AI
  // explain phrases; every phrase names the editorconfig, the
  // formatting rules or the project indent, so neighbours
  // ("format this document", "read my settings", "explain this
  // file", "what indent does this file use", "what is the tab
  // size") keep their intents.
  // CMake reader (explain this cmake / what targets does this
  // cmake have / what does the app target link) — static
  // parsing, cmake is never run, phrases in cmakePhrase.ts.
  // Before the makefile phrases and the ask-codebase catch-all
  // below; every phrase names cmake or a target plus linking,
  // so neighbours ("what targets does this makefile have",
  // "what does the build target do", "list tasks", "explain
  // this file") keep their intents.
  // GitLab CI reader (explain this gitlab ci / list gitlab
  // jobs / what does the build job do) — static parsing, a
  // pipeline is never triggered, phrases in gitlabCiPhrase.ts.
  // Before the ask-codebase "what does … do" catch-all below,
  // which would otherwise swallow the job question; neighbours
  // ("explain this workflow", "what jobs are in this workflow",
  // "what does the build target do", "explain this file",
  // "what keys are here") match nothing there.
  // Azure Pipelines reader (explain this azure pipeline /
  // list azure jobs / what does the azure build job do) —
  // static parsing, a pipeline is never triggered, phrases in
  // azurePhrase.ts. Before the GitLab phrases, which would
  // read "azure build" as a GitLab job name, and before the
  // ask-codebase catch-all; every phrase names azure, so the
  // bare "explain this pipeline" and "what does the build
  // job do" stay GitLab's, and neighbours ("explain this
  // workflow", "list gitlab jobs", "explain this file",
  // "what keys are here") match nothing there.
  // Jenkinsfile reader (explain this jenkinsfile / list
  // jenkins stages / what does the build stage do) — static
  // parsing, Jenkins is never run, phrases in
  // jenkinsPhrase.ts. Before the Azure and GitLab phrases
  // and the ask-codebase catch-all, which would otherwise
  // swallow the stage question; explain/list phrases name
  // jenkins, and the bare stage question is Jenkins's
  // because no other reader owns "stage", so neighbours
  // ("explain this pipeline", "what does the build job do",
  // "list azure stages", "explain this workflow", "explain
  // this file") keep their intents.
  // pre-commit config reader (explain this pre-commit config /
  // list pre-commit hooks / what hooks run on commit) — static
  // parsing, hooks are never installed or run, phrases in
  // precommitPhrase.ts. Before the ask-codebase "what does …
  // do" catch-all below and well before the git phrases, so
  // the commit question is never a commit message; neighbours
  // ("what changed", "commit with message fix hooks", "explain
  // this file", "what keys are here") match nothing there.
  const precommitIntent = parsePrecommitPhrase(text, raw);
  if (precommitIntent) {
    return precommitIntent;
  }
  const jenkinsIntent = parseJenkinsPhrase(text, raw);
  if (jenkinsIntent) {
    return jenkinsIntent;
  }
  const azureIntent = parseAzurePhrase(text, raw);
  if (azureIntent) {
    return azureIntent;
  }
  // CircleCI config reader (explain this circleci config /
  // list circleci jobs / what does the build job do in
  // circleci) — static parsing, a pipeline is never
  // triggered, phrases in circleCiPhrase.ts. Before the
  // GitLab phrases, which would read "circleci build" as a
  // GitLab job name, and before the ask-codebase catch-all;
  // every phrase names circleci or circle ci, so the bare
  // "explain this pipeline" and "what does the build job
  // do" stay GitLab's, and neighbours ("explain this
  // workflow", "list gitlab jobs", "explain this file",
  // "what keys are here") match nothing there.
  const circleCiIntent = parseCircleCiPhrase(text, raw);
  if (circleCiIntent) {
    return circleCiIntent;
  }
  const gitlabCiIntent = parseGitlabCiPhrase(text, raw);
  if (gitlabCiIntent) {
    return gitlabCiIntent;
  }
  // Ansible playbook reader (explain this playbook / list
  // ansible tasks / what roles does this use) — static parsing,
  // ansible is never run, phrases in ansiblePhrase.ts. Before
  // the ask-codebase catch-all below, which would otherwise
  // swallow the playbook and roles questions; neighbours
  // ("list tasks", "explain this file", "what keys are here",
  // the k8s and GitLab phrases) match nothing there.
  const ansibleIntent = parseAnsiblePhrase(text, raw);
  if (ansibleIntent) {
    return ansibleIntent;
  }
  // dbt project reader (explain this dbt project / list dbt
  // models / what packages does this dbt project use) — static
  // parsing, dbt is never run and no warehouse is connected to,
  // phrases in dbtPhrase.ts. Before the ask-codebase catch-all
  // below and the package phrases; every phrase names dbt, so
  // neighbours ("explain this query", "explain this file",
  // "what keys are here", "list dependencies") keep theirs.
  const dbtIntent = parseDbtPhrase(text, raw);
  if (dbtIntent) {
    return dbtIntent;
  }
  // Gradle reader (explain this gradle build / list gradle
  // dependencies / what gradle tasks are defined) — static
  // parsing, gradle is never run, phrases in gradlePhrase.ts.
  // Before the ask-codebase catch-all below, the package and
  // task phrases and the AI explain phrases; every phrase
  // names gradle, so neighbours ("list dependencies", "list
  // tasks", "what targets does this makefile have", "explain
  // this file") keep their intents.
  const gradleIntent = parseGradlePhrase(text, raw);
  if (gradleIntent) {
    return gradleIntent;
  }
  // sbt reader (explain this sbt build / list sbt
  // dependencies / what scala version does this use) —
  // static parsing, sbt is never run, phrases in
  // sbtPhrase.ts. Before the ask-codebase catch-all below,
  // the package phrases and the AI explain phrases; every
  // phrase names sbt or the scala version, so neighbours
  // ("list dependencies", "explain this gradle build",
  // "explain this maven build", "explain this file") keep
  // their intents.
  const sbtIntent = parseSbtPhrase(text, raw);
  if (sbtIntent) {
    return sbtIntent;
  }
  // Bazel reader (explain this bazel build / what targets
  // does this bazel file have / what does the app target
  // depend on) — static parsing, bazel is never run,
  // phrases in bazelPhrase.ts. Before the cmake and
  // makefile phrases and the ask-codebase catch-all below;
  // every phrase names bazel/starlark or a target plus
  // depending, so neighbours ("what targets does this
  // makefile have", "what does the build target do", "what
  // does the app target link", "explain this gradle build",
  // "list tasks", "explain this file") keep their intents.
  const bazelIntent = parseBazelPhrase(text, raw);
  if (bazelIntent) {
    return bazelIntent;
  }
  const cmakeIntent = parseCMakePhrase(text, raw);
  if (cmakeIntent) {
    return cmakeIntent;
  }
  // Conan + vcpkg reader (explain this conanfile / list
  // conan dependencies / explain this vcpkg manifest) —
  // static parsing, conan and vcpkg are never run and
  // nothing is downloaded, phrases in conanPhrase.ts.
  // Before the ask-codebase catch-all below; every phrase
  // names conan or vcpkg, so neighbours ("explain this
  // cmake", "list dependencies", "explain this file") keep
  // their intents.
  const conanIntent = parseConanPhrase(text, raw);
  if (conanIntent) {
    return conanIntent;
  }
  // Maven pom.xml reader (explain this pom / list maven
  // dependencies / what plugins does this build use) — static
  // parsing, mvn is never run, nothing is downloaded and
  // settings.xml is never read, phrases in mavenPhrase.ts.
  // Before the ask-codebase catch-all below; every phrase
  // names maven or the pom, so neighbours ("explain this
  // gradle build", "list dependencies", "explain this file",
  // "what keys are here") keep their intents.
  const mavenIntent = parseMavenPhrase(text, raw);
  if (mavenIntent) {
    return mavenIntent;
  }
  // Airflow DAG reader (explain this dag / list dag tasks /
  // what runs after the extract task) — static parsing,
  // Airflow and Python are never run and the file is never
  // imported, phrases in airflowPhrase.ts. After the
  // ansible, dbt, bazel, cmake and conan phrases and before
  // the ask-codebase catch-all below, which would otherwise
  // swallow "what does this dag do"; neighbours ("list
  // tasks", "list ansible tasks", "explain this file",
  // "what does the app target depend on") keep theirs.
  const airflowIntent = parseAirflowPhrase(text, raw);
  if (airflowIntent) {
    return airflowIntent;
  }
  const editorconfigIntent = parseEditorconfigPhrase(text, raw);
  if (editorconfigIntent) {
    return editorconfigIntent;
  }
  const makefileIntent = parseMakefilePhrase(text, raw);
  if (makefileIntent) {
    return makefileIntent;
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
  // Fold/unfold function/block/all, toggle, and the spoken folded
  // list — phrases in foldPhrase.ts, before the Hindi tables so an
  // unfold ("इस फंक्शन को खोलो") is never an open-file guess.
  const foldIntent = parseFoldPhrase(text, raw);
  if (foldIntent) {
    return foldIntent;
  }
  // Hover / definition / references (spoken F12 family) — exact and
  // named phrases in hoverPhrase.ts. Before "go to symbol" and voice
  // search below, so "go to definition" / "find references" are
  // never a symbol or a text search.
  const hoverIntent = parseHoverPhrase(text);
  if (hoverIntent) {
    return hoverIntent;
  }
  // Structural selection/navigation (matching bracket, inside /
  // including a pair, expand / shrink selection) — exact phrases
  // in structuralPhrase.ts. Before "go to symbol", voice search
  // and the selection phrases below, so "go to matching bracket"
  // is never a symbol and "select inside brackets" never a search;
  // neighbours ("select this function", "go to line 42", fold's
  // bare "expand") match nothing there.
  const structuralIntent = parseStructuralPhrase(text, raw);
  if (structuralIntent) {
    return structuralIntent;
  }
  // Document reading granularity (this / next / previous
  // paragraph or sentence, paragraph/heading counts) — exact
  // phrases in docReadPhrase.ts. Before "go to symbol", voice
  // search and the reading phrases below, so "next paragraph"
  // is never a search; neighbours ("read this line / file",
  // "next error / function", "continue reading", the preview
  // page's "list headings") match nothing there.
  const docReadIntent = parseDocReadPhrase(text, raw);
  if (docReadIntent) {
    return docReadIntent;
  }
  // CSV/TSV table reading (rows and columns, this / next /
  // previous row, go to row 5, read column age, find row where
  // city is Mumbai) — exact phrases in csvTablePhrase.ts. Before
  // "go to symbol", voice search and the reading phrases below,
  // so "next row" is never a search; neighbours ("read this
  // line", "next error", "go to line 5", "find login in this
  // file") match nothing there.
  const csvTableIntent = parseCsvTablePhrase(text, raw);
  if (csvTableIntent) {
    return csvTableIntent;
  }
  // Git blame ("who wrote this line / this function", "when was
  // this line last changed") — exact phrases in blamePhrase.ts,
  // before the Hindi tables and the generic git phrases far below,
  // so a blame ask is never a commit message or a branch name, and
  // "git status" / "last commits" are never hijacked by it.
  const blameIntent = parseBlamePhrase(text);
  if (blameIntent) {
    return blameIntent;
  }
  // Imports by voice (list / go to one / any unused) — exact
  // phrases in importPhrase.ts. Before the Hindi tables, "go to
  // symbol" and voice search, so "go to import react" is never a
  // symbol; neighbours ("organize imports", "remove unused
  // imports", "list dependencies", "go to definition") match
  // nothing there and keep their intents.
  const importIntent = parseImportPhrase(text, raw);
  if (importIntent) {
    return importIntent;
  }
  // File format info + safe conversion (indentation / line endings /
  // file info; conversions only preview) — exact phrases in
  // fileFormatPhrase.ts. Before the Hindi tables, "go to symbol"
  // and voice search; neighbours ("format document", "indent this
  // line", "set font size to 18", "next tab") match nothing there
  // and keep their intents.
  const fileFormatIntent = parseFileFormatPhrase(text, raw);
  if (fileFormatIntent) {
    return fileFormatIntent;
  }
  // Compare files by voice (with clipboard / with an open file,
  // next/previous difference) — phrases in comparePhrase.ts. Before
  // the Hindi tables, "go to symbol" and voice search; the git
  // diff-review phrases far below ("review changes", "next change",
  // "next diff", "diff summary", "what changed") and the clipboard
  // phrases ("read clipboard", "paste clipboard") match nothing
  // there and keep their intents.
  // Safe env reader (list env keys / is X set in this env / compare
  // env with env example / what env files are in this project) —
  // phrases in envPhrase.ts. Before compare files, so "compare env
  // with env example" is the env comparison, and before the Hindi
  // tables and voice search; neighbours ("list keys" for JSON,
  // "file info", "compare with auth", "list variables" for the
  // debugger) match nothing there and keep their intents. Asks for
  // a value are claimed only to be refused out loud.
  const envIntent = parseEnvPhrase(text, raw);
  if (envIntent) {
    return envIntent;
  }
  const compareIntent = parseComparePhrase(text, raw);
  if (compareIntent) {
    return compareIntent;
  }
  // Regex explainer (explain this regex / explain regex ^[a-z]+$ /
  // test this regex against abc123) — deterministic, no AI, phrases
  // in regexPhrase.ts. Before the Hindi tables and the AI explain
  // phrases below, so "explain this regex" is never an AI ask;
  // neighbours ("explain this function / error / code", "test this
  // function", "explain this regex with ai") match nothing there.
  const regexIntent = parseRegexPhrase(text, raw);
  if (regexIntent) {
    return regexIntent;
  }
  // Colour reader (what colour is this / contrast with white or
  // black / contrast between two spoken colours / list colours in
  // this file) — exact phrases and anchored captures in
  // colourPhrase.ts. Before the Hindi tables, "go to symbol" and
  // voice search; neighbours ("turn on high contrast", "dark
  // theme", "what is this", "read this line") match nothing there
  // and keep their intents.
  const colourIntent = parseColourPhrase(text, raw);
  if (colourIntent) {
    return colourIntent;
  }
  // Cron explainer (explain this cron / explain cron 0 9 * * 1-5 /
  // when does this cron run next) — deterministic, no AI, phrases
  // in cronPhrase.ts. Before the Hindi tables and the AI explain
  // phrases below; neighbours ("explain this regex / function /
  // error", "explain this cron with ai") match nothing there.
  const cronIntent = parseCronPhrase(text, raw);
  if (cronIntent) {
    return cronIntent;
  }
  // Semver range reader (explain this version range / does
  // version 1.5.0 satisfy this range / is 2.0.0 allowed by
  // ^1.2.3 / what is the latest allowed version) — deterministic,
  // no registry, phrases in semverPhrase.ts. Before the Hindi
  // tables, package phrases and the AI explain phrases;
  // neighbours ("list dependencies", "check for outdated
  // packages", "what is the latest version", "convert this
  // number") match nothing there.
  const semverIntent = parseSemverPhrase(text, raw);
  if (semverIntent) {
    return semverIntent;
  }
  // Go / Rust manifest reader (explain this go module / cargo
  // file, what go version does this need, list rust
  // dependencies) — static parsing, no build or network,
  // phrases in manifestPhrase.ts. Before the Hindi tables,
  // package phrases and the AI explain phrases; every phrase
  // names its manifest, so neighbours ("list dependencies",
  // "project summary", "go to definition") keep their intents.
  const manifestIntent = parseManifestPhrase(text, raw);
  if (manifestIntent) {
    return manifestIntent;
  }
  // Runtime version reader (what node version does this project
  // need / what runtime versions does this project need / what
  // python version is pinned) — static reading of .nvmrc,
  // .tool-versions, package.json engines/volta/packageManager
  // and friends, phrases in runtimePhrase.ts. Before the
  // pyproject phrases (which own "what python version does this
  // need"), the Hindi tables, package phrases and the AI explain
  // phrases; neighbours ("list runtime dependencies", "what
  // version is this package", semver range phrases) match
  // nothing there.
  const runtimeIntent = parseRuntimePhrase(text, raw);
  if (runtimeIntent) {
    return runtimeIntent;
  }
  // Pyproject reader (explain this pyproject / what python
  // version does this need / list python dependencies) —
  // deterministic, no network, never installs, phrases in
  // pyprojectPhrase.ts. Before the Hindi tables, package phrases
  // and the AI explain phrases; neighbours ("list dependencies",
  // "list scripts", "project summary", "explain this pyproject
  // with ai") match nothing there and keep their intents.
  const pyprojectIntent = parsePyprojectPhrase(text, raw);
  if (pyprojectIntent) {
    return pyprojectIntent;
  }
  // tsconfig reader (explain this tsconfig / is strict mode on /
  // what target does this compile to) — deterministic, phrases in
  // tsconfigPhrase.ts. Before the Hindi tables and the AI explain
  // phrases; neighbours ("what keys are here", "file info",
  // "read my settings", "explain this file", "explain this
  // tsconfig with ai") match nothing there.
  const tsconfigIntent = parseTsconfigPhrase(text, raw);
  if (tsconfigIntent) {
    return tsconfigIntent;
  }
  // SQL query reader (explain this query / what tables does this
  // query use / is this query destructive) — deterministic, no AI,
  // never executes SQL; phrases in sqlPhrase.ts. Before the Hindi
  // tables, voice search and the AI explain phrases; neighbours
  // ("explain this function / regex / cron", "describe this table",
  // "run tests", "explain this query with ai") match nothing there.
  const sqlIntent = parseSqlPhrase(text, raw);
  if (sqlIntent) {
    return sqlIntent;
  }
  // Dockerfile reader (explain this dockerfile / what base image
  // does this use / what ports does this expose / check this
  // dockerfile) — static, never builds; phrases in
  // dockerPhrase.ts. Before the Hindi tables and the AI explain
  // phrases; neighbours ("explain this query / cron / regex",
  // "list env keys", "explain this dockerfile with ai") match
  // nothing there.
  const dockerIntent = parseDockerPhrase(text, raw);
  if (dockerIntent) {
    return dockerIntent;
  }
  // GitHub Actions workflow reader (explain this workflow / what
  // jobs are in this workflow / when does this workflow run) —
  // exact phrases in actionsPhrase.ts, every one carrying
  // "workflow". Before the Hindi tables and the AI explain phrases;
  // neighbours ("explain this cron", "what keys are here",
  // "project summary", "explain this workflow with ai") match
  // nothing there and keep their intents.
  const actionsIntent = parseActionsPhrase(text, raw);
  if (actionsIntent) {
    return actionsIntent;
  }
  // Number/unit converter (what is this number in hex / convert
  // 255 to hex / convert 1024 bytes to kilobytes / convert 90
  // minutes to hours / what is this timestamp) — anchored,
  // validated captures in convertPhrase.ts. After the file-format
  // phrases, so "convert indentation to spaces", "convert tabs to
  // spaces" and "convert line endings to lf" keep their intents;
  // "convert this file to pdf", "convert to camel case" and
  // "confirm conversion" match nothing there either.
  const convertIntent = parseConvertPhrase(text, raw);
  if (convertIntent) {
    return convertIntent;
  }
  // Token and hash identifier (what is this token / identify this
  // string / decode this jwt / is this token expired) — exact
  // phrases in tokenPhrase.ts. After the env phrases, so asking
  // for an env value stays refused there and never becomes a way
  // to have a secret spoken, and after colour/convert, so "what
  // is this number/colour/timestamp" keep their readers. The
  // handler describes the token; it never speaks it in full.
  const tokenIntent = parseTokenPhrase(text, raw);
  if (tokenIntent) {
    return tokenIntent;
  }
  // Accessibility audit (check accessibility of this file / next
  // accessibility issue / list headings and landmarks in this
  // page) — exact phrases in a11yPhrase.ts. Neighbours match
  // nothing there: "list headings" still means the rendered page
  // preview, "next error" / "list errors" still mean diagnostics.
  const a11yIntent = parseA11yPhrase(text, raw);
  if (a11yIntent) {
    return a11yIntent;
  }
  // Workspace-wide search and result navigation — phrases in
  // workspaceSearchPhrase.ts. Before the Hindi tables, the repo
  // tour and in-file search, so "search the project for login" /
  // "पूरे प्रोजेक्ट में login ढूंढो" is a project search answered in
  // the language asked, while "find login in this file" (no project
  // scope named) falls through to voice search below unchanged.
  const workspaceSearchIntent = parseWorkspaceSearchPhrase(text, raw);
  if (workspaceSearchIntent) {
    return workspaceSearchIntent;
  }
  // JSON/YAML key navigation ("what keys are here", "go to key
  // scripts", "next key") — exact phrases in jsonNavPhrase.ts.
  // Before "go to symbol" and voice search below, so a key jump is
  // never a symbol; neighbours ("go to function login", "go to
  // line 42", outline, bare "where am i") match nothing there.
  const jsonNavIntent = parseJsonNavPhrase(text, raw);
  if (jsonNavIntent) {
    return jsonNavIntent;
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
  // Phrases live in debugPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const debugIntent = parseDebugPhrase(text, raw);
  if (debugIntent) {
    return debugIntent;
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
  // Phrases live in fileExplorerPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const fileExplorerIntent = parseFileExplorerPhrase(text, raw);
  if (fileExplorerIntent) {
    return fileExplorerIntent;
  }

  // --- Editing: rename / extract / find / replace / select -------------
  // Phrases live in editingPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const editingIntent = parseEditingPhrase(text);
  if (editingIntent) {
    return editingIntent;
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
  // --- Multi-cursor ---------------------------------------------------
  // Phrases live in multiCursorPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts).
  // Called before voice search so "select all occurrences of this
  // word" means the word at the cursor, not a search for the
  // literal words "this word"; the named form falls through.
  const multiCursorIntent = parseMultiCursorPhrase(text);
  if (multiCursorIntent) {
    return multiCursorIntent;
  }
  // --- Voice search: walk matches, count them, find, replace ---------
  // Phrases live in searchPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const searchIntent = parseSearchPhrase(text);
  if (searchIntent) {
    return searchIntent;
  }
  // --- Selection / line editing -------------------------------------------
  // Phrases live in selectionPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const selectionIntent = parseSelectionPhrase(text);
  if (selectionIntent) {
    return selectionIntent;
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
  // Phrases live in tabPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const tabIntent = parseTabPhrase(text, raw);
  if (tabIntent) {
    return tabIntent;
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

  // --- Dictation ("dictate …" / "type …" / "insert …", spell mode,
  // bare "camel case …") ------------------------------------------------
  // Patterns live in dictatePhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts).
  const dictateIntent = parseDictatePhrase(text);
  if (dictateIntent) {
    return dictateIntent;
  }

  // --- Terminal / panels (before "open …", so "open terminal" wins) -----
  // Phrases live in terminalPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const terminalIntent = parseTerminalPhrase(text, raw);
  if (terminalIntent) {
    return terminalIntent;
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
  // Phrases live in settingsPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const settingsIntent = parseSettingsPhrase(text, raw);
  if (settingsIntent) {
    return settingsIntent;
  }
  // --- Packages by voice ---------------------------------------------------
  // Phrases live in packagePhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const packageIntent = parsePackagePhrase(text, raw);
  if (packageIntent) {
    return packageIntent;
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
  // Phrases live in readingPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const readingIntent = parseReadingPhrase(text);
  if (readingIntent) {
    return readingIntent;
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
  // Phrases live in testRunnerPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const testRunnerIntent = parseTestRunnerPhrase(text, raw);
  if (testRunnerIntent) {
    return testRunnerIntent;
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
  // Phrases live in gitPhrase.ts (parseVoiceCommand is at
  // TypeScript's control-flow size limit — see taskPhrase.ts);
  // called at the same point, so precedence is unchanged.
  const gitIntent = parseGitPhrase(text);
  if (gitIntent) {
    return gitIntent;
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

/**
 * Intents that mutate or destroy. A trailing negation must veto
 * these even when a free-text capture swallowed it: "replace foo
 * with bar mat karo" used to parse as replace foo -> "bar mat
 * karo", "install package lodash mat karo" as installing a package
 * literally named "lodash mat karo", and "delete bookmark login
 * mat karo" as a delete. The exact cancel phrases ("paste mat
 * karo", "install mat karo", "band mat karo") are cancel* intents,
 * not in this set, so they still cancel a pending confirmation.
 * Content intents are deliberately absent: "dictate hello mat
 * karo" and "add note hello mat karo" are the user dictating those
 * words, not negating a command.
 */
const NEGATION_VETOED_INTENTS = new Set([
  'replace',
  'renameSymbol',
  'renameFile',
  'deleteFile',
  'deleteLine',
  'deleteBookmark',
  'deleteNote',
  'installPackage',
  'forgetMacro',
  'createFile',
  'generateCode',
  'insertSnippet',
  'extractFunction',
  'organizeImports',
  'applyQuickFix',
  'approveDiffHunk',
  'undoDiffHunk',
  'pasteClipboard',
  'duplicateLine',
  'moveLine',
  'gitCommit',
  'gitPush',
  'gitCheckout',
  'mergePullRequest',
  'createPullRequest',
  'runTerminalCommand',
  'killTerminal',
  'closeTab',
  'closeEditor',
]);

/** Trailing Hindi/English negation: "… mat karo", "… do not". */
const TRAILING_NEGATION =
  /(?:^|\s)(?:(?:mat|nahi|nahin)\s+karo|(?:मत|नहीं|नही)\s+करो|do\s+not|dont|don't)$/;

/**
 * Parse one (already transcribed) voice command into an Intent,
 * with a final negation veto (see NEGATION_VETOED_INTENTS) so a
 * negated destructive command is refused as unknown, never read
 * as the command it negates.
 */
export function parseVoiceCommand(
  input: string,
  macros: MacroLike[] = [],
): Intent {
  const intent = parseVoiceCommandInner(input, macros);
  if (
    NEGATION_VETOED_INTENTS.has(intent.type) &&
    TRAILING_NEGATION.test(normalizeTranscript(input.trim()))
  ) {
    return { type: 'unknown', raw: input.trim() };
  }
  return intent;
}
