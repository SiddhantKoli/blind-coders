/**
  * Blind Coders — voice-first coding for blind and low-vision developers.
  *
  * Extension entry point. Wires VS Code commands to the Gradium voice layer
  * (gradium.ts), the audio layer (audio.ts) and the editor command handlers
  * (commands.ts), with the parser (parser.ts) in the middle.
  *
  * Key rules:
  * - No API key here, ever. GradiumVoice resolves it from
 *   SecretStorage/env (the legacy plain setting is migrated once).
  * - With no key, voice falls back to the on-device path (offlineVoice.ts):
  *   readback speaks through the OS text-to-speech, and commands are
  *   transcribed locally by whisper.cpp once its model is downloaded.
  *   The "Simulate voice command" path still works without a key: spoken
  *   confirmations fall back to visible messages when no voice path works,
  *   so the whole pipeline can be tested with no mic and no key.
  * - The extension never crashes on voice errors; it reports and continues.
  */

import * as vscode from 'vscode';
import { ifLazyLoaded, lazyNamespace } from './lazyModule';
import { GradiumVoice, NoApiKeyError, readVoiceSettings } from './gradium';
import type { SttSession, S2sSession } from './gradium';
import { AudioPlayer, setBundledRecorderPath, startMicCapture } from './audio';
import type { MicHandle } from './audio';
import { OfflineVoice, WHISPER_FULL_DOWNLOAD_MB, resolveTtsVoice } from './offlineVoice';
import { formatOfflineVoiceStatus } from './offlineMatrix';
import { LocalModel, LOCAL_MODEL_DOWNLOAD_MB, formatLocalModelStatus } from './localModel';
import { VoiceSidebarProvider } from './sidebar';
import type { VoiceStatus } from './sidebar';
// Handler modules load lazily on first use (see lazyModule.ts):
// activation only needs the voice/audio/offline core below, not
// GitHub/TDD/app-builder/etc. code for commands never spoken.
const voiceclone = lazyNamespace<typeof import('./voiceclone')>(() =>
  require('./voiceclone'),
);
const cmd = lazyNamespace<typeof import('./commands')>(() =>
  require('./commands'),
);
const appBuilder = lazyNamespace<typeof import('./appBuilder')>(() =>
  require('./appBuilder'),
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
const aiProvider = lazyNamespace<typeof import('./aiProvider')>(() =>
  require('./aiProvider'),
);
import {
  GRADIUM_API_KEY_SECRET,
  LEGACY_GRADIUM_API_KEY_SETTING,
  clearGradiumKey,
  storeGradiumKey,
} from './gradiumKey';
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
const whatsNewHandlers = lazyNamespace<
  typeof import('./whatsNewHandlers')
>(() => require('./whatsNewHandlers'));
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
// The parser is the heaviest thing activation used to load: it
// statically imports ~98 phrase modules (111 out/ modules, ~1.1 MB
// of the 131 modules / ~1.4 MB extension graph), yet it only runs
// on the first spoken or typed command — and that first command
// already loads commands.ts. Load it lazily like every handler
// family so startup pays only for the voice core.
const parser = lazyNamespace<typeof import('./parser')>(() =>
  require('./parser'),
);
import type { SpeakFn } from './commands';
import { sessionTracker } from './sessionRecap';
const helpModule = lazyNamespace<typeof import('./help')>(() => require('./help'));
import {
  WELCOME_SEEN_KEY,
  formatWelcome,
  shouldSpeakWelcome,
} from './onboarding';
import {
  listeningPrompt,
  resolveVerbosity,
  splitSpokenText,
} from './spoken';
import type { TeachSession } from './macros';
const macrosModule = lazyNamespace<typeof import('./macros')>(() =>
  require('./macros'),
);
import { SpeechQueue } from './speechQueue';
import type { SpeechPriority } from './speechQueue';
import { TerminalReader } from './terminalReader';
import { CueTracker, taskEndCue } from './cues';
import { redactSecrets } from './redact';
import type { EarconKind } from './earcons';

let voice: GradiumVoice | undefined;
let museSecrets: vscode.SecretStorage | undefined;
/** Bookmark persistence (context.workspaceState, set in activate). */
let bookmarkStore: vscode.Memento | undefined;
/** Tutorial progress (context.globalState, set in activate). */
let tutorialStore: vscode.Memento | undefined;
let audioPlayer: AudioPlayer | undefined;
/** Offline fallback (OS TTS + local whisper STT); undefined before activate. */
let offline: OfflineVoice | undefined;
/** Local small-model scaffold (llama.cpp + Qwen2.5-Coder); undefined before activate. */
let localModel: LocalModel | undefined;
/** Cached at activation: is OS text-to-speech available for readback? */
let offlineTtsAvailable = false;
let listening = false;
/** True while a listening/translation session is still connecting. */
let startingListening = false;
let startingTranslation = false;
/** Offline capture cap: 5 minutes at 24 kHz 16-bit mono. */
const MAX_OFFLINE_PCM_BYTES = 24000 * 2 * 300;
let offlinePcmBytes = 0;
/** True while listening through the offline path (no Gradium session). */
let offlineListening = false;
/** Mic PCM captured during an offline listening session (24 kHz mono). */
let offlinePcm: Uint8Array[] = [];
let translating = false;
let sttSession: SttSession | undefined;
let s2sSession: S2sSession | undefined;
let micHandle: MicHandle | undefined;
let statusBar: vscode.StatusBarItem | undefined;
let output: vscode.OutputChannel | undefined;
let sidebar: VoiceSidebarProvider | undefined;
let vadTimer: NodeJS.Timeout | undefined;
let terminalReader: TerminalReader | undefined;
let cueTracker: CueTracker | undefined;
/** Active "teach me a command" session, if the user is teaching one. */
let teachSession: TeachSession | undefined;
/** When the user last spoke (server VAD), for the silence auto-stop. */
let lastSpeechAt = 0;
/** True once a final transcript arrived in the current listening session. */
let heardFinal = false;

function log(message: string): void {
  // Last line of defence: a Bearer token quoted by any SDK error,
  // or the Gradium key itself echoed bare, must never land in the
  // output channel. voice.redact knows the key without exposing it.
  const safe = voice ? voice.redact(message) : redactSecrets(message, []);
  output?.appendLine(`[blind-coders] ${safe}`);
}

function updateStatus(speaking = false): void {
  // Keep the sidebar's status in step with the status bar.
  let voiceStatus: VoiceStatus = 'idle';
  if (voice && !voice.hasKey()) {
    // No key: the sidebar shows whether on-device speech covers us.
    voiceStatus = offlineTtsAvailable ? 'offline' : 'no-key';
  } else if (translating) {
    voiceStatus = 'translating';
  } else if (listening) {
    voiceStatus = speaking ? 'hearing' : 'listening';
  }
  sidebar?.setStatus(voiceStatus);
  if (!statusBar) {
    return;
  }
  if (voice && !voice.hasKey()) {
    if (offlineTtsAvailable) {
      statusBar.text = '$(mic) Blind Coders: offline voice';
      statusBar.tooltip =
        'Blind Coders — ready with no setup. Offline voice is bundled; ' +
        'Gradium and Gemini keys are optional upgrades.';
    } else {
      statusBar.text = '$(circle-slash) Blind Coders: no API key';
      statusBar.tooltip =
        'Blind Coders — no Gradium API key. Run "Blind Coders: Set Gradium API Key" or set the GRADIUM_API_KEY environment variable.';
    }
  } else if (translating) {
    statusBar.text = '$(globe) Blind Coders: translating';
    statusBar.tooltip = 'Blind Coders is translating speech — activate to stop';
  } else if (listening) {
    statusBar.text = speaking
      ? '$(mic-filled) Blind Coders: hearing you…'
      : '$(mic-filled) Blind Coders: listening';
    statusBar.tooltip = speaking
      ? 'Blind Coders is hearing you — activate to stop listening'
      : 'Blind Coders is listening — activate to stop';
  } else {
    statusBar.text = '$(mic) Blind Coders';
    statusBar.tooltip = 'Blind Coders — activate to start listening';
  }
  // Screen readers do not read the $(icon) text or the tooltip of a
  // status-bar item; give it an explicit name, label and button role
  // that track the same state the tooltip describes.
  statusBar.accessibilityInformation = {
    label: String(statusBar.tooltip),
    role: 'button',
  };
}

/**
  * The one speech queue every utterance goes through (see
  * speechQueue.ts): confirmations, readback, terminal announcements
  * and errors can no longer talk over each other, errors preempt
  * readback, and stop/barge-in cancels current + queued speech.
  * Cancelling also recalls PCM already scheduled in the audio
  * webview, which aborting the TTS stream alone cannot do.
  */
const speechQueue = new SpeechQueue(
  (text, signal) => speakUtterance(text, signal),
  () => audioPlayer?.stop(),
);

/**
  * Speak text, queued behind anything already speaking. With
  * `priority: 'error'` the utterance jumps the queue and preempts
  * normal speech in progress. Resolves when the utterance finishes
  * or is cancelled — cancellation is silent, never an error popup.
  */
async function speak(
  text: string,
  priority: SpeechPriority = 'normal',
): Promise<void> {
  // Remember announcements (palette, terminal auto-announce, welcome)
  // so "repeat that" can say the last one again. The voice path also
  // records through commands.ts; consecutive duplicates collapse, and
  // listening prompts are skipped inside the tracker.
  sessionTracker.recordAnnouncement(text);
  await speechQueue.enqueue(text, priority);
}

/**
  * Replay the welcome introduction (1+2 chord in the sidebar, the
  * scoped "1 2"/"2 1" keybindings, palette, "getting started").
  * The chord can arrive twice for one press — webview handler and
  * host keybinding — so replays inside 1.5 s collapse to one.
  */
let lastWelcomeReplayAt = 0;
function speakWelcomeReplay(): void {
  const now = Date.now();
  if (now - lastWelcomeReplayAt < 1500) {
    return;
  }
  lastWelcomeReplayAt = now;
  void speak(
    formatWelcome({
      hasGradiumKey: voice?.hasKey() ?? false,
      offlineTtsAvailable,
    }),
  );
}

/** Speak an error: preempts readback instead of queueing behind it. */
async function speakError(text: string): Promise<void> {
  await speak(text, 'error');
}

/**
  * Stop speaking now — current utterance and everything queued —
  * and silence audio already handed to the speakers (including
  * sonify/translation PCM the queue does not own). Returns how many
  * queued/speaking utterances were cancelled. This is the
  * "stop speaking" command/intent and the push-to-talk barge-in:
  * pressing the talk key while Blind Coders is mid-readback cuts
  * the readback off so the user can give the next command.
  */
function stopSpeaking(): number {
  const cancelled = speechQueue.stop();
  audioPlayer?.stop();
  return cancelled;
}

/**
  * Speak one utterance (the queue's speaker). Gradium TTS first; when
  * it is unavailable (no key, network error) the offline fallback
  * speaks through the OS text-to-speech, and only when that is
  * unavailable too does the confirmation become a visible message.
  * An aborted signal (stop/barge-in/preemption) ends the utterance
  * silently: no fallback re-speak, no popup of text the user just
  * told us to stop saying.
  */
async function speakUtterance(
  text: string,
  signal: AbortSignal,
): Promise<void> {
  // One utterance per chunk: both TTS paths cap a single utterance at
  // 30 s, so a long readback spoken whole is killed mid-sentence and
  // then re-spoken from the start by the fallback (see spoken.ts).
  const unspoken: string[] = [];
  let gradiumFailed = false;
  for (const chunk of splitSpokenText(text)) {
    if (signal.aborted) {
      return;
    }
    if (!gradiumFailed) {
      try {
        await voice!.speak(
          chunk,
          (audio) => {
            // Audio arriving after cancellation must not sound.
            if (!signal.aborted) {
              audioPlayer?.play(audio);
            }
          },
          signal,
        );
        continue;
      } catch (err) {
        if (signal.aborted) {
          return;
        }
        // Do not retry Gradium for every later chunk of this same
        // message: a dead network would add a stall per chunk.
        gradiumFailed = true;
        log(`speak via Gradium failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (offlineFallbackEnabled() && offline) {
      const voiceName = resolveTtsVoice(readVoiceSettings().sourceLanguage);
      const result = await offline.speak(
        chunk,
        voiceName,
        signal,
        settingsVoiceHandlers.currentSpeechRate(),
      );
      if (result === 'cancelled' || signal.aborted) {
        return;
      }
      if (result === 'ok') {
        continue;
      }
    }
    unspoken.push(chunk);
  }
  if (unspoken.length > 0 && !signal.aborted) {
    // Keyless mode (or every voice path down): the confirmation is
    // still shown once, so the simulate path and all command handlers
    // stay testable without a key.
    void vscode.window.showInformationMessage(
      `Blind Coders: ${unspoken.join('\n')}`,
    );
  }
}

/** `blindCoders.offlineFallback` (default true) gates the on-device path. */
function offlineFallbackEnabled(): boolean {
  return vscode.workspace
    .getConfiguration('blindCoders')
    .get<boolean>('offlineFallback', true);
}

/**
  * Play one earcon cue through the audio panel, unless the user turned
  * earcons off (`blindCoders.earconsEnabled`). Earcons need no key:
  * the tones are synthesized locally.
  */
function playCue(kind: EarconKind): void {
  const enabled = vscode.workspace
    .getConfiguration('blindCoders')
    .get<boolean>('earconsEnabled', true);
  if (!enabled) {
    return;
  }
  audioPlayer?.playEarcon(kind);
}

/**
  * Hold-to-talk equivalent (see docs/PLAN.md): VS Code keybindings cannot
  * express key-down/key-up, so true hold-to-talk is impossible here. The
  * achievable equivalent is VAD auto-stop — when listening starts via the
  * push-to-talk key and nothing is said for `silenceTimeoutMs`, listening
  * stops by itself. Once a final transcript arrives in a session the
  * auto-stop disarms, so a real conversation is not cut off mid-flow.
  */
function readAutoStopSettings(): { autoStop: boolean; silenceTimeoutMs: number } {
  const cfg = vscode.workspace.getConfiguration('blindCoders');
  return {
    autoStop: cfg.get<boolean>('autoStopOnSilence', true),
    silenceTimeoutMs: Math.max(500, cfg.get<number>('silenceTimeoutMs', 2500)),
  };
}

/** Guard wrapper: live voice features need a key; everything else still works. */
function requireVoice(): boolean {
  if (!voice!.hasKey()) {
    void vscode.window.showWarningMessage(
      'Blind Coders: no Gradium API key set. Run "Blind Coders: Set Gradium API Key" or set the GRADIUM_API_KEY environment variable, then try again.',
    );
    return false;
  }
  return true;
}

/** Run one transcript (spoken or simulated) through the parser + handlers. */
async function dispatchVoiceCommand(transcript: string): Promise<void> {
  // While teaching a command, every transcript belongs to the teach flow,
  // not the parser — it is the phrase, a step, or "done" / "cancel".
  if (teachSession?.active) {
    if (await teachSession.handle(transcript)) {
      log(`teach: "${transcript}"`);
      sidebar?.addCommand(transcript, 'teaching a command');
      return;
    }
  }
  // Macros are read fresh every time, so edits in settings.json apply
  // immediately without a reload.
  const intent = parser.parseVoiceCommand(transcript, cmd.loadMacros());
  log(`heard: "${transcript}" -> ${intent.type}`);
  // A short blip confirms the command was understood (not for unknowns:
  // those get the spoken "I don't know that command" instead).
  if (intent.type !== 'unknown') {
    playCue('commandAccepted');
  }
  // Record the spoken confirmation so the sidebar history shows results.
  let lastSpoken = '';
  const recordingSpeak: SpeakFn = async (text) => {
    lastSpoken = text;
    await speak(text);
  };
  await cmd.executeIntent(intent, recordingSpeak, {
    onStopListening: () => stopListening(),
    onStopSpeaking: () => stopSpeaking(),
    onStartTranslation: (targetLanguage) => startTranslation(targetLanguage),
    onStopTranslation: () => stopTranslation(),
    terminalReader,
    onCloneVoice: () => cloneVoiceCommand(),
    museSecrets,
    githubSecrets: museSecrets,
    onSetGitHubToken: () => setGitHubTokenCommand(),
    onSetGradiumApiKey: () => setGradiumApiKeyCommand(),
    onClearGradiumApiKey: () => clearGradiumApiKeyCommand(),
    onTeachCommand: () => startTeachSession(),
    onPlaySonify: (pcm) => audioPlayer?.play(pcm),
    offlineStatus: async () => offlineStatusLine(),
    bookmarkStore,
    noteStore: bookmarkStore,
    tutorialStore,
    testHistoryStore: bookmarkStore,
  });
  sidebar?.addCommand(transcript, lastSpoken || intent.type);
}

/** Prompt for a GitHub token and store it in SecretStorage only. */
async function setGitHubTokenCommand(): Promise<void> {
  // The token is typed into a password input box and stored in VS Code
  // SecretStorage only — it is never spoken, logged or written to a file.
  const token = (
    await vscode.window.showInputBox({
      prompt: 'Enter your GitHub token (stored in VS Code SecretStorage only)',
      password: true,
      validateInput: (value) =>
        value.trim() ? undefined : 'Enter a GitHub token.',
    })
  )?.trim();
  if (!token) {
    return;
  }
  if (!museSecrets) {
    await speak('Secure storage is not available.');
    return;
  }
  if (await github.storeGitHubToken(museSecrets, token)) {
    await speak('GitHub token saved.');
  } else {
    await speak('Could not save the GitHub token in secure storage.');
  }
}

/** Prompt for a Gradium API key and store it in SecretStorage only. */
async function setGradiumApiKeyCommand(): Promise<void> {
  // Password input box -> SecretStorage. The key is never spoken,
  // logged, exported or written to a setting or file.
  const key = (
    await vscode.window.showInputBox({
      prompt: 'Enter your Gradium API key (stored in VS Code SecretStorage only)',
      password: true,
      validateInput: (value) =>
        value.trim() ? undefined : 'Enter a Gradium API key.',
    })
  )?.trim();
  if (!key) {
    return;
  }
  if (!museSecrets || !(await storeGradiumKey(museSecrets, key))) {
    await speak('Could not save the Gradium API key in secure storage.');
    return;
  }
  // A legacy plain copy must not outlive the new stored key.
  await voice?.remigrateLegacyKey();
  await voice?.refreshKey();
  updateStatus();
  await speak('Gradium API key saved. Voice is ready.');
}

/** Delete the Gradium API key from SecretStorage. */
async function clearGradiumApiKeyCommand(): Promise<void> {
  if (!museSecrets || !(await clearGradiumKey(museSecrets))) {
    await speak('Could not clear the Gradium API key from secure storage.');
    return;
  }
  await voice?.refreshKey();
  updateStatus();
  await speak(
    process.env.GRADIUM_API_KEY?.trim()
      ? 'Gradium API key cleared from secure storage. The GRADIUM_API_KEY environment variable is still set, so voice still has a key.'
      : 'Gradium API key cleared.',
  );
}

/** Start (or restart) the guided "teach me a command" flow. */
async function startTeachSession(): Promise<void> {
  if (!teachSession) {
    teachSession = new macrosModule.TeachSession({
      speak,
      getMacros: () => cmd.loadMacros(),
      saveMacro: async (macro) => {
        const macros = cmd.loadMacros();
        await cmd.saveMacros([...macros, macro]);
      },
    });
  }
  await teachSession.start();
}

async function startListening(): Promise<void> {
  // Guard the connect window too: a double toggle while the session
  // is still connecting must not open two mics / two sessions.
  if (listening || startingListening) {
    return;
  }
  // Barge-in: pressing push-to-talk while Blind Coders is speaking
  // cuts the speech off first, so the user never has to talk over
  // (or wait out) a readback to give the next command.
  stopSpeaking();
  startingListening = true;
  try {
    if (voice!.hasKey()) {
      await startGradiumListening();
      return;
    }
    await startOfflineListening();
  } finally {
    startingListening = false;
  }
}

async function startGradiumListening(): Promise<void> {
  try {
    const { autoStop, silenceTimeoutMs } = readAutoStopSettings();
    lastSpeechAt = Date.now();
    heardFinal = false;
    sttSession = await voice!.startListening(
      (text, isFinal) => {
        log(`heard (${isFinal ? 'final' : 'partial'}): ${text}`);
        sidebar?.setTranscript(text, isFinal);
        if (isFinal) {
          heardFinal = true;
          void dispatchVoiceCommand(text);
        }
      },
      (vad) => {
        // Server VAD: low inactivity probability means the user is speaking.
        const speaking = vad.some((p) => p.inactivity_prob < 0.5);
        const silent = vad.length > 0 && vad.every((p) => p.inactivity_prob >= 0.8);
        if (speaking) {
          lastSpeechAt = Date.now();
          updateStatus(true);
          if (vadTimer) {
            clearTimeout(vadTimer);
          }
          vadTimer = setTimeout(() => updateStatus(false), 800);
        } else if (
          silent &&
          autoStop &&
          !heardFinal &&
          Date.now() - lastSpeechAt >= silenceTimeoutMs
        ) {
          // Hold-to-talk equivalent: pressed the key, said nothing — stop.
          log('auto-stop: silence after push-to-talk with no command heard');
          stopListening('Stopped listening — I did not hear anything.');
        }
      },
    );
    micHandle = startMicCapture(
      (chunk) => {
        void sttSession?.sendAudio(chunk);
      },
      (message) => {
        log(message);
        void vscode.window.showWarningMessage(message);
        // A dead mic is an error the user must hear, not just see:
        // it preempts whatever readback is in progress.
        void speakError(message);
      },
    );
    listening = true;
    updateStatus();
    playCue('listeningStarted');
    await speak(
      listeningPrompt(
        resolveVerbosity(
          vscode.workspace.getConfiguration('blindCoders').get('verbosity'),
        ),
        false,
      ),
    );
  } catch (err) {
    if (err instanceof NoApiKeyError) {
      void vscode.window.showWarningMessage(
        'Blind Coders: no Gradium API key set. Run "Blind Coders: Set Gradium API Key" or set the GRADIUM_API_KEY environment variable.',
      );
    } else {
      log(`startListening failed: ${err instanceof Error ? err.message : String(err)}`);
      void vscode.window.showErrorMessage(
        `Blind Coders: could not start listening (${err instanceof Error ? err.message : String(err)})`,
      );
      void speakError('Could not start listening. Check the Blind Coders output for details.');
    }
  }
}

/**
  * Offline listening (no API key): record the mic, and when the user stops
  * listening, transcribe the captured audio locally with whisper and run
  * the result through the normal parser + handlers. Slower than Gradium
  * (~2-3 s after stopping, and the model must be downloaded once) and with
  * no server VAD, so there is no silence auto-stop — the user stops with
  * the same push-to-talk toggle. Translation stays Gradium-only.
  */
async function startOfflineListening(): Promise<void> {
  if (!offlineFallbackEnabled() || !offline) {
    void vscode.window.showWarningMessage(
      'Blind Coders: no Gradium API key set. Run "Blind Coders: Set Gradium API Key" or set the GRADIUM_API_KEY environment variable, then try again.',
    );
    return;
  }
  const stt = offline.sttStatus();
  if (stt.unsupported) {
    void vscode.window.showWarningMessage(
      `Blind Coders: no API key, and offline commands are unavailable here (${stt.unsupported}). Run "Blind Coders: Set Gradium API Key" to use voice.`,
    );
    return;
  }
  if (!stt.binary || (!stt.model && !stt.baseModel)) {
    void vscode.window.showWarningMessage(
      'Blind Coders: offline voice files are missing from this install. ' +
        'Reinstall Blind Coders, or run "Blind Coders: Check Offline Voice".',
    );
    return;
  }
  offlinePcm = [];
  offlinePcmBytes = 0;
  micHandle = startMicCapture(
    (chunk) => {
      offlinePcmBytes += chunk.length;
      if (offlinePcmBytes > MAX_OFFLINE_PCM_BYTES) {
        // Forgotten mic: stop and transcribe what we have rather
        // than growing memory without bound.
        log('offline listen: 5 minute cap reached, stopping');
        stopListening('Stopped listening after five minutes. Transcribing what I heard.');
        return;
      }
      offlinePcm.push(chunk);
    },
    (message) => {
      log(message);
      void vscode.window.showWarningMessage(message);
      void speakError(message);
    },
  );
  offlineListening = true;
  listening = true;
  updateStatus();
  await speak(
    listeningPrompt(
      resolveVerbosity(
        vscode.workspace.getConfiguration('blindCoders').get('verbosity'),
      ),
      true,
    ),
  );
}

function stopListening(message = 'Stopped listening.'): void {
  // "Stop" means stop: cut off any readback in progress instead of
  // queueing "Stopped listening" behind it. (The offline path below
  // re-dispatches the transcribed command, whose reply then queues
  // after the stopped message, in order.)
  stopSpeaking();
  if (vadTimer) {
    clearTimeout(vadTimer);
    vadTimer = undefined;
  }
  micHandle?.stop();
  micHandle = undefined;
  sttSession?.stop();
  sttSession = undefined;
  if (offlineListening) {
    offlineListening = false;
    const pcm = offlinePcm;
    offlinePcm = [];
    offlinePcmBytes = 0;
    const language = readVoiceSettings().sourceLanguage;
    void (async () => {
      // Streamed: partial transcripts reach the sidebar as each window
      // finishes, so the user hears/reads what was caught so far instead
      // of waiting for the whole utterance.
      const text = await offline?.transcribePcmStreaming(pcm, language, (partial, isFinal) => {
        log(`heard (offline, partial): ${partial}`);
        sidebar?.setTranscript(partial, isFinal);
      });
      if (text) {
        log(`heard (offline): ${text}`);
        sidebar?.setTranscript(text, true);
        await dispatchVoiceCommand(text);
      } else {
        log('offline listen: no speech recognised');
      }
    })();
  }
  heardFinal = false;
  if (!listening) {
    return;
  }
  listening = false;
  updateStatus();
  void speak(message);
}

/**
  * Start a Gradium speech-to-speech translation session (Phase 2).
  * `targetLanguage` comes from "translate to <language>" and applies to this
  * session only; otherwise the configured target language is used. The
  * sidebar shows the active pair (source = STT language).
  */
async function startTranslation(targetLanguage?: string): Promise<void> {
  if (translating || startingTranslation) {
    return;
  }
  if (!requireVoice()) {
    return;
  }
  stopSpeaking(); // barge-in, same as push-to-talk listening
  startingTranslation = true;
  try {
    const settings = readVoiceSettings();
    const effectiveTarget = (targetLanguage ?? '').trim() || settings.targetLanguage;
    s2sSession = await voice!.startSpeechToSpeech(
      (chunk) => audioPlayer?.play(chunk),
      (text) => {
        log(`translated: ${text}`);
        sidebar?.setTranscript(text, true);
      },
      effectiveTarget,
    );
    micHandle = startMicCapture(
      (chunk) => {
        void s2sSession?.sendAudio(chunk);
      },
      (message) => {
        log(message);
        void vscode.window.showWarningMessage(message);
        // A dead mic is an error the user must hear, not just see:
        // it preempts whatever readback is in progress.
        void speakError(message);
      },
    );
    translating = true;
    updateStatus();
    sidebar?.setTranslationPair(settings.sourceLanguage, effectiveTarget);
    await speak(
      `Translating from ${settings.sourceLanguage} to ${effectiveTarget}. Speak, and I will speak it back in the target language.`,
    );
  } catch (err) {
    log(`startTranslation failed: ${err instanceof Error ? err.message : String(err)}`);
    void vscode.window.showErrorMessage(
      `Blind Coders: could not start translation (${err instanceof Error ? err.message : String(err)})`,
    );
    void speakError('Could not start translation. Check the Blind Coders output for details.');
  } finally {
    startingTranslation = false;
  }
}

function stopTranslation(): void {
  stopSpeaking();
  micHandle?.stop();
  micHandle = undefined;
  s2sSession?.stop();
  s2sSession = undefined;
  if (!translating) {
    return;
  }
  translating = false;
  updateStatus();
  sidebar?.clearTranslationPair();
  void speak('Stopped translating.');
}

/** "Clone my voice" — runs the voice clone setup flow (voiceclone.ts). */
async function cloneVoiceCommand(): Promise<void> {
  await voiceclone.cloneVoiceFlow(voice!, speak);
}

/**
  * Live offline-voice status line for the "what works offline" voice
  * command: what the OS TTS can do and whether the offline STT files
  * are downloaded. Empty when there is no offline voice at all, so the
  * static capability matrix speaks on its own.
  */
function offlineStatusLine(): string {
  if (!offline) {
    return '';
  }
  const tts = offline.isTtsAvailable();
  const stt = offline.sttStatus();
  return formatOfflineVoiceStatus({
    ttsAvailable: tts.available,
    ttsDetail: tts.detail,
    sttBinary: stt.binary,
    sttModel: stt.model,
    sttUnsupported: stt.unsupported,
  });
}

/**
  * Report the local small-model scaffold's state and, when it is
  * missing and the `blindCoders.localModelEnabled` setting is on,
  * offer the one-time download (~494 MB). The status always says
  * plainly that the model is unproven until a prompt runs through it.
  */
async function checkLocalModel(): Promise<void> {
  if (!localModel) {
    return;
  }
  const status = localModel.status();
  await speak(formatLocalModelStatus(status));
  if (status.unsupported || (status.runtime && status.model)) {
    return;
  }
  const enabled = vscode.workspace
    .getConfiguration('blindCoders')
    .get<boolean>('localModelEnabled', false);
  if (!enabled) {
    await speak(
      'The local model is off by default. Turn on blindCoders.localModelEnabled to download it.',
    );
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    `Blind Coders: the local small model needs a one-time download of about ${LOCAL_MODEL_DOWNLOAD_MB} MB ` +
      '(llama.cpp runtime + Qwen2.5-Coder model). Download now?',
    'Download local model',
  );
  if (choice !== 'Download local model') {
    return;
  }
  await speak('Downloading the local model. This takes a few minutes on a fast connection.');
  const ok = await localModel.ensure((label, downloaded, total) => {
    const mb = Math.floor(downloaded / 1048576);
    log(
      `download ${label}: ${mb} MB` +
        (total ? ` of ${(total / 1048576).toFixed(0)} MB` : ''),
    );
  });
  await speak(
    ok
      ? 'Local model downloaded. It still needs a first prompt to prove it runs on this machine.'
      : 'Local model download failed. See the Blind Coders output channel for details.',
  );
}

/**
  * Report the offline fallback's state and, when the STT model is missing,
  * offer the one-time download (~227 MB: binary + tiny + base models).
  * Spoken as well as shown, so a blind user gets the answer without
  * reading the screen.
  */
async function checkOfflineVoice(): Promise<void> {
  if (!offline) {
    return;
  }
  const tts = offline.isTtsAvailable();
  const stt = offline.sttStatus();
  const sttLine = stt.unsupported
    ? `Commands (STT): unavailable — ${stt.unsupported}.`
    : `Commands (STT): binary ${stt.binary ? 'downloaded' : 'not downloaded'}, ` +
      `tiny model ${stt.model ? 'downloaded' : 'not downloaded'}, ` +
      `base model ${stt.baseModel ? 'downloaded' : 'not downloaded'} (base is used for Hindi).`;
  const report =
    'Offline voice, used when Gradium has no key or no network. ' +
    `Readback (TTS): ${tts.available ? `available — ${tts.detail}.` : `unavailable — ${tts.detail}.`} ` +
    sttLine;
  await speak(report);
  if (stt.unsupported || (stt.binary && stt.model && stt.baseModel)) {
    return;
  }
  // Tiny + binary present but base missing: offer just the base model
  // (~142 MB) instead of re-downloading everything.
  if (stt.binary && stt.model && !stt.baseModel) {
    const baseChoice = await vscode.window.showInformationMessage(
      'Blind Coders: offline commands work, but Hindi uses the tiny model. ' +
        'Download the base model (about 142 MB, once) for better Hindi?',
      'Download base model',
    );
    if (baseChoice !== 'Download base model') {
      return;
    }
    await speak('Downloading the base model. This takes about a minute on a fast connection.');
    const baseOk = await offline.ensureBaseModel();
    await speak(
      baseOk
        ? 'Base model downloaded. Hindi commands should work better now.'
        : 'Base model download failed. Offline commands still work with the tiny model.',
    );
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    `Blind Coders: offline commands need a one-time download of about ${WHISPER_FULL_DOWNLOAD_MB} MB ` +
      '(whisper.cpp binary + tiny speech model + base model for Hindi). Download now?',
    'Download offline voice',
  );
  if (choice !== 'Download offline voice') {
    return;
  }
  await speak('Downloading offline voice. This takes about a minute on a fast connection.');
  // Throttle progress logging to whole-MB steps (it fires per chunk).
  let lastLoggedMb = -1;
  const ok = await offline.ensureStt((label, downloaded, total) => {
    const mb = Math.floor(downloaded / 1048576);
    if (mb === lastLoggedMb) {
      return;
    }
    lastLoggedMb = mb;
    log(
      `download ${label}: ${mb} MB` +
        (total ? ` of ${(total / 1048576).toFixed(0)} MB` : ''),
    );
  });
  await speak(
    ok
      ? 'Offline voice is ready. Press Ctrl Alt Space and speak a command.'
      : 'Offline voice download failed. See the Blind Coders output channel for details.',
  );
}

/**
  * Simulate a voice command: type a phrase and run it through the parser +
  * handlers exactly as if it were spoken. This is how the whole pipeline is
  * tested with no mic and no API key.
  */
async function simulateVoiceCommand(): Promise<void> {
  const phrase = await vscode.window.showInputBox({
    prompt: 'Type a voice command (e.g. "open file auth", "go to line forty two")',
    placeHolder: 'open file …',
  });
  if (!phrase?.trim()) {
    return;
  }
  await dispatchVoiceCommand(phrase);
}

export function activate(context: vscode.ExtensionContext): void {
  museSecrets = context.secrets;
  bookmarkStore = context.workspaceState;
  tutorialStore = context.globalState;
  voice = new GradiumVoice(context.secrets);
  audioPlayer = new AudioPlayer(context);
  setBundledRecorderPath(context.extensionPath);
  offline = new OfflineVoice({
    storageDir: context.globalStorageUri.fsPath,
    bundledWhisperDir: `${context.extensionPath}/bin/win32-x64/whisper`,
    play: (chunk) => audioPlayer?.play(chunk),
    onLog: (message) => log(message),
  });
  localModel = new LocalModel({
    storageDir: context.globalStorageUri.fsPath,
    onLog: (message) => log(message),
  });
  // Probe TTS availability in the background: the Windows SAPI probe
  // is a ~1 s PowerShell spawn and must not block activation. The
  // result is cached in OfflineVoice and drives the status bar /
  // sidebar state once it lands; the welcome below waits for it so
  // it never claims offline speech is missing when it is not.
  const ttsProbe = offline.warmTtsAvailability().then((tts) => {
    offlineTtsAvailable = tts.available;
    updateStatus();
    return tts;
  });
  output = vscode.window.createOutputChannel('Blind Coders');
  context.subscriptions.push(output);
  sidebar = new VoiceSidebarProvider((action) => {
    switch (action) {
      case 'startListening':
        void startListening();
        return;
      case 'stopListening':
        stopListening();
        return;
      case 'startTranslation':
        void startTranslation();
        return;
      case 'stopTranslation':
        stopTranslation();
        return;
      case 'cloneVoice':
        void cloneVoiceCommand();
        return;
      case 'whereAmI':
        void cmd.whereAmI(speak);
        return;
      case 'replayWelcome':
        speakWelcomeReplay();
        return;
    }
  });
  sidebar.setLargeText(
    vscode.workspace
      .getConfiguration('blindCoders')
      .get<boolean>('largeText', false),
  );
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      VoiceSidebarProvider.viewId,
      sidebar,
    ),
  );
  // Recent files track every editor the user lands in, however it
  // was opened (voice, palette, mouse), so "recent files" and "open
  // most recent file" reflect real use, not just voice opens.
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) {
        void fileExplorerHandlers.recordRecentFile(
          editor.document.uri,
          context.workspaceState,
        );
      }
    }),
  );
  statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  statusBar.name = 'Blind Coders voice';
  statusBar.command = 'blindCoders.toggleVoice';
  // Own the status bar immediately: if anything below throws, VS Code
  // must dispose it instead of leaving an orphan that points at a
  // command that never registered (the real-Windows failure).
  context.subscriptions.push(statusBar, audioPlayer);
  statusBar.show();
  updateStatus();
  // Terminal capture runs with or without an API key: output is local
  // text, and its auto-announce speaks through the same keyless fallback.
  // Optional subsystem: a failure here must never kill activation
  // before the view provider and commands exist.
  try {
    terminalReader = new TerminalReader((text, priority) => {
      // A failed command preempts readback; a successful one queues.
      void speak(text, priority);
    });
    terminalReader.start(context);
    context.subscriptions.push(terminalReader);
  } catch (err) {
    terminalReader = undefined;
    log(`Terminal reader unavailable, continuing without it: ${String(err)}`);
  }

  // Earcon wiring (see cues.ts for the rules): a build task that ends
  // with exit code 0 chimes, a test task that fails buzzes, and new
  // errors in the active file blip. Nothing else plays a cue.
  try {
    cueTracker = new CueTracker();
    context.subscriptions.push(
    vscode.tasks.onDidEndTaskProcess((event) => {
      const group = event.execution.task.group;
      const kind =
        group === vscode.TaskGroup.Build
          ? 'build'
          : group === vscode.TaskGroup.Test
            ? 'test'
            : 'other';
      const cue = taskEndCue(event.exitCode, kind);
      if (cue) {
        playCue(cue);
      }
    }),
    vscode.languages.onDidChangeDiagnostics((event) => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !cueTracker) {
        return;
      }
      const uri = editor.document.uri;
      if (!event.uris.some((u) => u.toString() === uri.toString())) {
        return;
      }
      const errors = vscode.languages
        .getDiagnostics(uri)
        .filter((d) => d.severity === vscode.DiagnosticSeverity.Error).length;
      const cue = cueTracker.diagnosticsCue(uri.toString(), errors);
      if (cue) {
        playCue(cue);
      }
    }),
    );
  } catch (err) {
    cueTracker = undefined;
    log(`Earcon cues unavailable, continuing without them: ${String(err)}`);
  }

  // Session tracking for "what did I do": edits and saves from any
  // source (typing, voice, other extensions), in memory only. Only
  // real documents count — output channels and other schemes do not.
  const trackDocument = (doc: vscode.TextDocument, saved: boolean): void => {
    if (doc.uri.scheme !== 'file' && doc.uri.scheme !== 'untitled') {
      return;
    }
    const name = doc.fileName.split(/[\\/]/).pop() ?? doc.fileName;
    if (saved) {
      sessionTracker.recordFileSaved(name);
    } else {
      sessionTracker.recordFileEdited(name);
    }
  };
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.contentChanges.length > 0) {
        trackDocument(event.document, false);
      }
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => trackDocument(doc, true)),
  );

  const register = (
    id: string,
    handler: (...args: unknown[]) => unknown,
  ): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(`blindCoders.${id}`, handler),
    );
  };

  register('startListening', () => void startListening());
  register('stopListening', () => stopListening());
  register('stopSpeaking', () => stopSpeaking());
  register('toggleVoice', () => {
    if (listening) {
      stopListening();
    } else {
      void startListening();
    }
  });
  register('readSelection', () => void cmd.readSelection(speak));
  register('whereAmI', () => void cmd.whereAmI(speak));
  register('spellWord', () => void cmd.spellCurrentWord(speak));
  register('toggleDictationSpellMode', () =>
    void cmd.toggleDictationSpellMode(speak),
  );
  register('dictateCodeSpeak', async () => {
    const phrase = await vscode.window.showInputBox({
      prompt:
        'Type what you would say, e.g. "camel case user name equals double quote x double quote"',
      placeHolder: 'camel case user name …',
    });
    if (phrase?.trim()) {
      await cmd.dictateText(phrase, speak);
    }
  });
  register('readCharacters', () => void cmd.readCharacters(speak));
  register('whatIsSelected', () => void cmd.whatIsSelected(speak));
  register('readErrors', () => void cmd.readProblems(speak));
  register('listErrorsInFile', () => void cmd.listErrors('file', speak));
  register('listErrorsInWorkspace', () => void cmd.listErrors('workspace', speak));
  register('nextError', () => void cmd.nextError(speak));
  register('prevError', () => void cmd.prevError(speak));
  register('firstError', () => void cmd.firstError(speak));
  register('lastError', () => void cmd.lastError(speak));
  register('fileOutline', () => void symbolHandlers.spokenFileOutline(speak));
  register('listFunctions', () => void symbolHandlers.listSymbols('function', speak));
  register('listClasses', () => void symbolHandlers.listSymbols('class', speak));
  register('goToFunction', async () => {
    const name = await vscode.window.showInputBox({
      prompt: 'Function to jump to (spoken names work, e.g. fetch user)',
      placeHolder: 'fetch user',
    });
    if (name?.trim()) {
      await symbolHandlers.goToNamedSymbol(name.trim(), 'function', speak);
    }
  });
  register('nextFunction', () => void symbolHandlers.stepSymbol('function', 1, speak));
  register('previousFunction', () => void symbolHandlers.stepSymbol('function', -1, speak));
  register('nextClass', () => void symbolHandlers.stepSymbol('class', 1, speak));
  register('previousClass', () => void symbolHandlers.stepSymbol('class', -1, speak));
  register('explainFunction', () => void understand.explainFunction(speak));
  register('generateTests', () =>
    void testgen.generateTestsForFunction(speak, context.secrets, false),
  );
  register('generateTestsWithMuse', () =>
    void testgen.generateTestsForFunction(speak, context.secrets, true),
  );
  register('sonifyFile', () =>
    void sonify.sonifyFileStructure(speak, (pcm) => audioPlayer?.play(pcm)),
  );
  register('describeFileStructure', () => void sonify.describeFileStructure(speak));
  register('nextSonifiedFunction', () => void sonify.nextSonifiedFunction(speak));
  register('prevSonifiedFunction', () => void sonify.prevSonifiedFunction(speak));
  register('findUsages', async () => {
    const name = await vscode.window.showInputBox({
      prompt: 'Symbol to find usages for (leave empty for the symbol under the cursor)',
      placeHolder: 'login',
    });
    await understand.findUsages(name?.trim() || undefined, speak);
  });
  register('explainError', () => void understand.explainError(speak));
  register('explainWithMuse', () => understand.explainWithMuse('code', speak, context.secrets));
  register('askMuseAboutError', () => understand.explainWithMuse('error', speak, context.secrets));
  register('askMuseFollowUp', async () => {
    const question = (await vscode.window.showInputBox({
      prompt: 'Follow-up question about the last Muse explanation',
      placeHolder: 'Why is it slow?',
    }))?.trim();
    if (!question) {
      return;
    }
    await understand.askMuseFollowUp(question, speak, context.secrets);
  });
  register('explainMore', () =>
    understand.askMuseFollowUp('Explain this in more detail.', speak, context.secrets));
  register('reviewFileWithMuse', () => museReview.reviewFileWithMuse(speak, context.secrets));
  register('suggestFixWithMuse', () => museReview.suggestFix(speak, context.secrets));
  register('confirmFix', () => museReview.confirmFix(speak));
  register('cancelFix', () => museReview.cancelFix(speak));
  register('explainSelection', () =>
    aiSelectionHandlers.explainSelection(speak, context.secrets));
  register('simplifySelection', () =>
    aiSelectionHandlers.proposeSimplifySelection(speak, context.secrets));
  register('addErrorHandling', () =>
    aiSelectionHandlers.proposeAddErrorHandling(speak, context.secrets));
  register('generateTestsPreview', () =>
    aiSelectionHandlers.proposeGenerateTestsPreview(speak, context.secrets));
  register('confirmAiPreview', () => aiSelectionHandlers.confirmAiPreview(speak));
  register('cancelAiPreview', () => aiSelectionHandlers.cancelAiPreview(speak));
  register('askCodebase', async () => {
    const question = await vscode.window.showInputBox({
      prompt: 'Ask the codebase (e.g. "where do we handle login?")',
      placeHolder: 'where do we handle login',
    });
    if (question?.trim()) {
      await pairProgrammer.askCodebase(question, speak, context.secrets);
    }
  });
  register('walkRepo', () => void pairProgrammer.walkRepo(speak));
  register('describeFile', () => void pairProgrammer.describeFile(speak, context.secrets));
  register('goThere', () => void pairProgrammer.goToPendingTarget(speak));
  register('setGradiumApiKey', () => void setGradiumApiKeyCommand());
  register('clearGradiumApiKey', () => void clearGradiumApiKeyCommand());
  register('setMuseApiKey', async () => {
    const key = (await vscode.window.showInputBox({
      prompt: 'Enter your Muse API key',
      password: true,
      validateInput: (value) => value.trim() ? undefined : 'Enter a Muse API key.',
    }))?.trim();
    if (!key) {
      return;
    }
    try {
      await context.secrets.store(understand.MUSE_API_KEY_SECRET, key);
    } catch {
      await speak('Could not save the Muse API key in secure storage.');
      return;
    }
    await speak('Muse API key saved.');
  });
  register('setGeminiApiKey', async () => {
    const key = (await vscode.window.showInputBox({
      prompt: 'Enter your Gemini API key (free from aistudio.google.com)',
      password: true,
      validateInput: (value) => value.trim() ? undefined : 'Enter a Gemini API key.',
    }))?.trim();
    if (!key) {
      return;
    }
    try {
      await context.secrets.store(aiProvider.GEMINI_API_KEY_SECRET, key);
    } catch {
      await speak('Could not save the Gemini API key in secure storage.');
      return;
    }
    await speak('Gemini API key saved. AI explanations will use Gemini.');
  });
  register('clearGeminiApiKey', async () => {
    try {
      await context.secrets.delete(aiProvider.GEMINI_API_KEY_SECRET);
    } catch {
      await speak('Could not clear the Gemini API key from secure storage.');
      return;
    }
    await speak(
      process.env.GEMINI_API_KEY?.trim()
        ? 'Gemini API key cleared from secure storage. The GEMINI_API_KEY environment variable is still set, so AI explanations still have a key.'
        : 'Gemini API key cleared.',
    );
  });
  register('clearMuseApiKey', async () => {
    try {
      await context.secrets.delete(understand.MUSE_API_KEY_SECRET);
    } catch {
      await speak('Could not clear the Muse API key from secure storage.');
      return;
    }
    await speak('Muse API key cleared.');
  });
  register('readTerminal', () => void cmd.readTerminal(speak, terminalReader));
  register('readTerminalAll', () => void cmd.readTerminalAll(speak, terminalReader));
  register('runTerminalCommand', async () => {
    const command = await vscode.window.showInputBox({
      prompt:
        'Command to run in the terminal (destructive commands ask for a spoken yes; denylisted ones are refused)',
      placeHolder: 'npm test',
    });
    if (command !== undefined) {
      await terminalVoiceHandlers.runTerminalCommand(command, speak);
    }
  });
  register('confirmTerminalCommand', () =>
    void terminalVoiceHandlers.confirmTerminalCommand(speak),
  );
  register('cancelTerminalCommand', () =>
    void terminalVoiceHandlers.cancelTerminalCommand(speak),
  );
  register('listTerminals', () =>
    void terminalVoiceHandlers.listTerminals(speak),
  );
  register('readLastTerminalOutput', () =>
    void terminalVoiceHandlers.readLastTerminalOutput(speak, terminalReader),
  );
  register('killTerminal', async () => {
    const target = await vscode.window.showInputBox({
      prompt:
        'Terminal to kill: a number from "list terminals", a name, or empty for the active one (you will be asked to confirm)',
      placeHolder: '2',
    });
    if (target === undefined) {
      return;
    }
    const trimmed = target.trim();
    const index = /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
    await terminalVoiceHandlers.killTerminal(
      index !== undefined
        ? { index }
        : { name: trimmed || undefined },
      speak,
    );
  });
  register('confirmKillTerminal', () =>
    void terminalVoiceHandlers.confirmKillTerminal(speak),
  );
  register('cancelKillTerminal', () =>
    void terminalVoiceHandlers.cancelKillTerminal(speak),
  );
  register('readTestResults', () =>
    void cmd.readTestResults(speak, terminalReader, bookmarkStore),
  );
  register('runTestsInFile', async () => {
    const file = await vscode.window.showInputBox({
      prompt:
        'Test file to run (partial name is fine; leave empty for the current file. An unrecognised runner asks for a spoken yes first)',
      placeHolder: 'auth.test.js',
    });
    if (file !== undefined) {
      await testRunnerHandlers.runTestsInFile(file.trim() || undefined, speak, {
        store: bookmarkStore,
        reader: terminalReader,
      });
    }
  });
  register('runSingleTest', async () => {
    const name = await vscode.window.showInputBox({
      prompt:
        'Test name to run (an unrecognised runner asks for a spoken yes first)',
      placeHolder: 'login rejects a bad password',
    });
    if (name?.trim()) {
      await testRunnerHandlers.runSingleTest(name.trim(), undefined, speak, {
        store: bookmarkStore,
        reader: terminalReader,
      });
    }
  });
  register('rerunFailedTests', () =>
    void testRunnerHandlers.rerunFailedTests(speak, {
      store: bookmarkStore,
      reader: terminalReader,
    }),
  );
  register('testSummaryHistory', () =>
    void testRunnerHandlers.testSummaryHistory(speak, {
      store: bookmarkStore,
      reader: terminalReader,
    }),
  );
  register('confirmTestCommand', () =>
    void testRunnerHandlers.confirmTestCommand(speak, {
      store: bookmarkStore,
      reader: terminalReader,
    }),
  );
  register('cancelTestCommand', () =>
    void testRunnerHandlers.cancelTestCommand(speak),
  );
  register('readPage', async () => {
    const url = await vscode.window.showInputBox({
      prompt: 'Page to read aloud (leave empty to use blindCoders.previewUrl)',
      placeHolder: 'http://localhost:3000',
      value: cmd.loadPreviewUrl(),
    });
    await cmd.readPage(url?.trim() || undefined, speak);
  });
  register('readPageHeadings', () => void cmd.readPageHeadings(speak));
  register('readPageButtons', () => void cmd.readPageButtons(speak));
  register('readPageLinks', () => void cmd.readPageLinks(speak));
  register('readPageMissingAlt', () => void cmd.readPageMissingAlt(speak));
  register('setBreakpoint', () => void debug.setBreakpointAtCursor(speak));
  register('removeBreakpoint', () => void debug.removeBreakpointAtCursor(speak));
  register('listBreakpoints', () => void debug.listBreakpoints(speak));
  register('setConditionalBreakpoint', async () => {
    const condition = await vscode.window.showInputBox({
      prompt: 'Condition for the breakpoint on this line (e.g. count > 10)',
      placeHolder: 'count > 10',
    });
    if (condition?.trim()) {
      await debug.setConditionalBreakpointAtCursor(condition, speak);
    }
  });
  register('listConditionalBreakpoints', () =>
    void debug.listConditionalBreakpoints(speak),
  );
  register('removeBreakpointCondition', () =>
    void debug.removeBreakpointConditionAtCursor(speak),
  );
  register('startDebugging', () => void debug.startDebugging(speak));
  register('stopDebugging', () => void debug.stopDebugging(speak));
  register('stepOver', () => void debug.debugStep('over', speak));
  register('stepInto', () => void debug.debugStep('into', speak));
  register('stepOut', () => void debug.debugStep('out', speak));
  register('continueDebugging', () => void debug.debugContinue(speak));
  register('evaluateVariable', async () => {
    const name = await vscode.window.showInputBox({
      prompt: 'Variable to evaluate in the active debug session',
      placeHolder: 'count',
    });
    if (name?.trim()) {
      await debug.debugValue(name, speak);
    }
  });
  register('setBreakpointAtLine', async () => {
    const line = await vscode.window.showInputBox({
      prompt: 'Line number for the breakpoint in this file',
      placeHolder: '12',
    });
    if (line?.trim()) {
      await debug.setBreakpointAtLine(Number(line.trim()), speak);
    }
  });
  register('removeBreakpointAtLine', async () => {
    const line = await vscode.window.showInputBox({
      prompt: 'Line number of the breakpoint to remove in this file',
      placeHolder: '12',
    });
    if (line?.trim()) {
      await debug.removeBreakpointAtLine(Number(line.trim()), speak);
    }
  });
  register('toggleBreakpoint', () =>
    void debug.toggleBreakpointAtCursor(speak),
  );
  register('enableBreakpoint', () =>
    void debug.setBreakpointEnabledAtCursor(true, speak),
  );
  register('disableBreakpoint', () =>
    void debug.setBreakpointEnabledAtCursor(false, speak),
  );
  register('removeAllBreakpoints', () =>
    void debug.removeAllBreakpoints(speak),
  );
  register('pauseDebugging', () => void debug.debugPause(speak));
  register('restartDebugging', () => void debug.debugRestart(speak));
  register('readCallStack', () => void debug.debugCallStack(speak));
  register('readVariables', () => void debug.debugVariables(speak));
  register('addWatch', async () => {
    const expression = await vscode.window.showInputBox({
      prompt: 'Expression to watch while debugging',
      placeHolder: 'count',
    });
    if (expression?.trim()) {
      await debug.addWatch(expression, speak);
    }
  });
  register('readWatchList', () => void debug.listWatch(speak));
  register('removeWatch', async () => {
    const target = await vscode.window.showInputBox({
      prompt: 'Watch expression or its number to remove',
      placeHolder: 'count',
    });
    if (target?.trim()) {
      await debug.removeWatch(target, speak);
    }
  });
  register('clearWatchList', () => void debug.clearWatch(speak));
  register('gitStatus', () => void git.gitStatus(speak));
  register('gitBranch', () => void git.gitBranch(speak));
  register('gitStatusDetailed', () => void git.gitStatusDetailed(speak));
  register('gitDiffSummary', () => void git.gitDiffSummary(speak));
  register('gitLastCommits', () => void git.gitLastCommits(undefined, speak));
  register('gitListBranches', () => void git.gitListBranches(speak));
  register('gitStashList', () => void stashHandlers.listStashes(speak));
  register('gitPush', () => void git.gitPush(speak));
  register('gitCommit', async () => {
    const message = await vscode.window.showInputBox({
      prompt: 'Commit message (stages all changes first)',
      placeHolder: 'fix login bug',
    });
    if (message?.trim()) {
      await git.gitCommit(message, speak);
    }
  });
  register('gitCheckout', async () => {
    const branch = await vscode.window.showInputBox({
      prompt: 'Branch to switch to (must already exist)',
      placeHolder: 'main',
    });
    if (branch?.trim()) {
      await git.gitCheckout(branch, speak);
    }
  });
  register('reviewDiff', () => void git.reviewDiff(speak));
  // During a PR review the same palette commands walk the PR's hunks.
  register('nextDiffHunk', () =>
    void (github.isPrReviewActive()
      ? github.nextPrHunk(speak)
      : git.nextDiffHunk(speak)),
  );
  register('prevDiffHunk', () =>
    void (github.isPrReviewActive()
      ? github.prevPrHunk(speak)
      : git.prevDiffHunk(speak)),
  );
  register('approveDiffHunk', () =>
    void (github.isPrReviewActive()
      ? github.approvePrHunk(speak, { secrets: context.secrets })
      : git.approveDiffHunk(speak)),
  );
  register('undoDiffHunk', () =>
    void (github.isPrReviewActive()
      ? github.undoPrHunk(speak, { secrets: context.secrets })
      : git.undoDiffHunk(speak)),
  );
  register('createPullRequest', () =>
    void github.createPullRequest(speak, { secrets: context.secrets }),
  );
  register('reviewPullRequest', async () => {
    const input = await vscode.window.showInputBox({
      prompt:
        'Pull request number (leave empty to review the active pull request)',
      placeHolder: '42',
    });
    const trimmed = input?.trim() ?? '';
    if (!trimmed) {
      await github.reviewPullRequest(undefined, speak, {
        secrets: context.secrets,
      });
      return;
    }
    const number = parseInt(trimmed, 10);
    if (Number.isNaN(number)) {
      await speak('That is not a pull request number.');
      return;
    }
    await github.reviewPullRequest(number, speak, {
      secrets: context.secrets,
    });
  });
  register('resolveConflict', async () => {
    const choice = await vscode.window.showQuickPick(['ours', 'theirs', 'both'], {
      placeHolder: 'Keep ours, theirs, or both?',
    });
    if (!choice) {
      return;
    }
    await github.resolveConflict(
      choice as 'ours' | 'theirs' | 'both',
      undefined,
      speak,
      { secrets: context.secrets },
    );
  });
  register('mergePullRequest', () =>
    void github.mergePullRequest(speak, { secrets: context.secrets }),
  );
  register('setGitHubToken', () => void setGitHubTokenCommand());
  register('clearGitHubToken', async () => {
    if (await github.clearGitHubToken(context.secrets)) {
      await speak('GitHub token cleared.');
    } else {
      await speak('Could not clear the GitHub token from secure storage.');
    }
  });
  register('simulateVoiceCommand', () => void simulateVoiceCommand());
  register('buildLoginPage', () =>
    void appBuilder.buildApp('login', speak, context.secrets),
  );
  register('buildSignupForm', () =>
    void appBuilder.buildApp('signup', speak, context.secrets),
  );
  register('buildForm', () =>
    void appBuilder.buildApp('form', speak, context.secrets),
  );
  register('buildNavbar', () =>
    void appBuilder.buildApp('navbar', speak, context.secrets),
  );
  register('buildDashboard', () =>
    void appBuilder.buildApp('dashboard', speak, context.secrets),
  );
  register('describeLastBuild', () => void appBuilder.describeLastBuild(speak));
  register('renameSymbol', async () => {
    const name = await vscode.window.showInputBox({
      prompt: 'New name for the symbol under the cursor (previewed first, nothing renames until you confirm)',
      placeHolder: 'signIn',
    });
    if (name?.trim()) {
      await refactorHandlers.renameSymbol(name, speak);
    }
  });
  register('extractFunction', () => void edit.extractFunction(speak));
  register('confirmRename', () => void refactorHandlers.confirmRename(speak));
  register('cancelRename', () => void refactorHandlers.cancelRename(speak));
  register('formatDocument', () => void refactorHandlers.formatDocument(speak));
  register('formatSelection', () => void refactorHandlers.formatSelection(speak));
  register('organizeImports', () => void refactorHandlers.organizeImports(speak));
  register('listQuickFixes', () => void refactorHandlers.listQuickFixes(speak));
  register('applyQuickFix', async () => {
    const choice = await vscode.window.showInputBox({
      prompt:
        'Quick fix number or words from its title (previewed first, nothing applies until you confirm)',
      placeHolder: '1',
    });
    if (choice?.trim()) {
      const trimmed = choice.trim();
      const asNumber = Number(trimmed);
      await refactorHandlers.applyQuickFix(
        Number.isInteger(asNumber) && String(asNumber) === trimmed
          ? asNumber
          : trimmed,
        speak,
      );
    }
  });
  register('confirmQuickFix', () => void refactorHandlers.confirmQuickFix(speak));
  register('cancelQuickFix', () => void refactorHandlers.cancelQuickFix(speak));
  register('findAll', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Text to find in the workspace',
      placeHolder: 'login',
    });
    if (text?.trim()) {
      await edit.findAll(text, 'workspace', speak);
    }
  });
  register('findInFile', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Text to find in this file',
      placeHolder: 'login',
    });
    if (text?.trim()) {
      await edit.findAll(text, 'file', speak);
    }
  });
  register('nextMatch', () => void edit.nextMatch(speak));
  register('previousMatch', () => void edit.prevMatch(speak));
  register('firstMatch', () => void edit.firstMatch(speak));
  register('lastMatch', () => void edit.lastMatch(speak));
  register('countMatches', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Text to count matches for (leave empty for the last search)',
      placeHolder: 'login',
    });
    if (text !== undefined) {
      await edit.countMatches(text.trim() || undefined, undefined, speak);
    }
  });
  register('searchWorkspace', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Text to search for in the whole project',
      placeHolder: 'login',
    });
    if (text?.trim()) {
      await workspaceSearchHandlers.searchWorkspace(text, speak);
    }
  });
  register('goToSearchResult', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Search result number to jump to',
      placeHolder: '3',
      validateInput: (v) =>
        /^\d+$/.test(v.trim()) && parseInt(v, 10) >= 1
          ? undefined
          : 'Enter a result number, 1 or more.',
    });
    if (text?.trim()) {
      await workspaceSearchHandlers.goToSearchResult(
        { kind: 'number', number: parseInt(text, 10) },
        speak,
      );
    }
  });
  register('nextSearchResult', () =>
    void workspaceSearchHandlers.nextSearchResult(speak),
  );
  register('previousSearchResult', () =>
    void workspaceSearchHandlers.prevSearchResult(speak),
  );
  register('replaceInFile', async () => {
    const from = await vscode.window.showInputBox({
      prompt: 'Text to replace in this file',
      placeHolder: 'token',
    });
    if (!from?.trim()) {
      return;
    }
    const to = await vscode.window.showInputBox({
      prompt: `Replace ${from} with`,
      placeHolder: 'authToken',
    });
    if (to !== undefined) {
      await edit.replaceInFile(from, to, speak);
    }
  });
  register('replaceInWorkspace', async () => {
    const from = await vscode.window.showInputBox({
      prompt: 'Text to replace in the workspace',
      placeHolder: 'token',
    });
    if (!from?.trim()) {
      return;
    }
    const to = await vscode.window.showInputBox({
      prompt: `Replace ${from} with`,
      placeHolder: 'authToken',
    });
    if (to !== undefined) {
      await edit.replaceInWorkspace(from, to, speak);
    }
  });
  register('confirmReplace', () => void edit.confirmReplace(speak));
  register('cancelReplace', () => void edit.cancelReplace(speak));
  register('selectNextLines', async () => {
    const count = await vscode.window.showInputBox({
      prompt: 'How many lines from the cursor down?',
      placeHolder: '5',
      value: '1',
      validateInput: (v) =>
        /^\d+$/.test(v.trim()) ? undefined : 'Enter a number of lines.',
    });
    if (count?.trim()) {
      await edit.selectLines('next', parseInt(count, 10), speak);
    }
  });
  register('selectPreviousLines', async () => {
    const count = await vscode.window.showInputBox({
      prompt: 'How many lines from the cursor up?',
      placeHolder: '3',
      value: '1',
      validateInput: (v) =>
        /^\d+$/.test(v.trim()) ? undefined : 'Enter a number of lines.',
    });
    if (count?.trim()) {
      await edit.selectLines('previous', parseInt(count, 10), speak);
    }
  });
  register('selectAllOccurrences', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Text to select every occurrence of',
      placeHolder: 'login',
    });
    if (text?.trim()) {
      await edit.selectAllOccurrences(text, speak);
    }
  });
  register('listSnippets', () =>
    void cmd.executeIntent({ type: 'listSnippets' }, speak),
  );
  register('insertSnippet', async () => {
    const picked = await vscode.window.showQuickPick(
      [
        { label: 'Function', snippetKind: 'function' as const },
        { label: 'Class', snippetKind: 'class' as const },
        { label: 'If statement', snippetKind: 'if' as const },
        { label: 'If else statement', snippetKind: 'ifElse' as const },
        { label: 'For loop', snippetKind: 'forLoop' as const },
        { label: 'Try catch / try except', snippetKind: 'tryCatch' as const },
        { label: 'React component', snippetKind: 'reactComponent' as const },
      ],
      { placeHolder: 'Which snippet?' },
    );
    if (!picked) {
      return;
    }
    let name: string | undefined;
    if (
      picked.snippetKind === 'function' ||
      picked.snippetKind === 'class' ||
      picked.snippetKind === 'reactComponent'
    ) {
      name = await vscode.window.showInputBox({
        prompt: `Name for the ${picked.label.toLowerCase()} (leave empty for a placeholder)`,
        placeHolder: picked.snippetKind === 'reactComponent' ? 'UserCard' : 'my function',
      });
    }
    await cmd.insertSnippetAtCursor(
      picked.snippetKind,
      name?.trim() ? name.trim() : undefined,
      speak,
    );
  });
  register('checkOfflineVoice', () => void checkOfflineVoice());
  register('checkLocalModel', () => void checkLocalModel());
  register('offlineStatus', () =>
    void cmd.executeIntent({ type: 'offlineStatus' }, speak, {
      offlineStatus: async () => offlineStatusLine(),
    }),
  );
  register('startTranslation', () => void startTranslation());
  register('stopTranslation', () => stopTranslation());
  register('cloneVoice', () => void cloneVoiceCommand());
  register('highContrastOn', () => void display.setHighContrast(true, speak));
  register('highContrastOff', () => void display.setHighContrast(false, speak));
  register('fontSizeBigger', () => void display.adjustFontSize('bigger', speak));
  register('fontSizeSmaller', () => void display.adjustFontSize('smaller', speak));
  register('wordWrapOn', () => void display.setWordWrap(true, speak));
  register('wordWrapOff', () => void display.setWordWrap(false, speak));
  register('screenReaderOn', () => void display.setScreenReaderMode(true, speak));
  register('screenReaderOff', () => void display.setScreenReaderMode(false, speak));
  register('verbosityBrief', () => void settingsVoiceHandlers.setVerbosity('brief', speak));
  register('verbosityNormal', () => void settingsVoiceHandlers.setVerbosity('normal', speak));
  register('speechRateFaster', () => void settingsVoiceHandlers.adjustSpeechRate('faster', speak));
  register('speechRateSlower', () => void settingsVoiceHandlers.adjustSpeechRate('slower', speak));
  register('setSpeechRate', async (...args: unknown[]) => {
    const n = typeof args[0] === 'number' ? args[0] : Number(
      await vscode.window.showInputBox({
        prompt: 'Speech rate in words per minute (80-400, on-device voice)',
        placeHolder: '200',
      }),
    );
    if (Number.isFinite(n) && n >= 1) {
      await settingsVoiceHandlers.setSpeechRate(n, speak);
    }
  });
  register('themeDark', () => void settingsVoiceHandlers.setTheme('dark', speak));
  register('themeLight', () => void settingsVoiceHandlers.setTheme('light', speak));
  register('setFontSize', async (...args: unknown[]) => {
    const n = typeof args[0] === 'number' ? args[0] : Number(
      await vscode.window.showInputBox({
        prompt: 'Font size (6-72)',
        placeHolder: '18',
      }),
    );
    if (Number.isFinite(n) && n >= 1) {
      await settingsVoiceHandlers.setFontSize(n, speak);
    }
  });
  register('languageHindi', () => void settingsVoiceHandlers.setLanguage('hi', speak));
  register('languageEnglish', () => void settingsVoiceHandlers.setLanguage('en', speak));
  register('readSettings', () => void settingsVoiceHandlers.readSettings(speak));
  register('listDependencies', () =>
    void packageVoiceHandlers.listDependencies('all', speak),
  );
  register('listDevDependencies', () =>
    void packageVoiceHandlers.listDependencies('devDependencies', speak),
  );
  register('listPackageScripts', () =>
    void packageVoiceHandlers.listPackageScripts(speak),
  );
  register('installPackage', async (...args: unknown[]) => {
    const given = typeof args[0] === 'string' ? args[0] : undefined;
    const input =
      given?.trim() ||
      (await vscode.window.showInputBox({
        prompt:
          'Package to install (the exact command is read back and you confirm before anything runs)',
        placeHolder: 'lodash, or lodash as a dev dependency',
      }));
    if (!input?.trim()) {
      return;
    }
    // Reuse the voice parser so typed and spoken installs share the
    // dev-dependency phrasing and the same denylist downstream.
    const intent = parser.parseVoiceCommand(`install package ${input.trim()}`);
    if (intent.type === 'installPackage') {
      await packageVoiceHandlers.proposeInstallPackage(
        intent.name,
        intent.dev,
        speak,
      );
    } else {
      await speak(
        'I could not understand that package name. Try a plain name like lodash, or "lodash as a dev dependency".',
      );
    }
  });
  register('confirmInstallPackage', () =>
    void packageVoiceHandlers.confirmInstallPackage(speak),
  );
  register('cancelInstallPackage', () =>
    void packageVoiceHandlers.cancelInstallPackage(speak),
  );
  register('checkOutdatedPackages', () =>
    void packageVoiceHandlers.checkOutdatedPackages(speak),
  );
  register('listTasks', () => void taskVoiceHandlers.listTasks(speak));
  register('runNamedTask', async (...args: unknown[]) => {
    const given = typeof args[0] === 'string' ? args[0] : undefined;
    const input =
      given?.trim() ||
      (await vscode.window.showInputBox({
        prompt:
          'Task or script to run (an unknown name is read back with the closest match before anything runs)',
        placeHolder: 'lint, or script dev',
      }));
    if (!input?.trim()) {
      return;
    }
    // Reuse the voice parser so typed and spoken names share the
    // task/script phrasing; a bare name means a task.
    const text = input.trim();
    const intent = parser.parseVoiceCommand(
      /^(?:task|script)\s+/i.test(text) ? `run ${text}` : `run task ${text}`,
    );
    if (intent.type === 'runNamedTask') {
      await taskVoiceHandlers.runNamedTask(intent.name, intent.kind, speak);
    } else {
      await speak(
        'I could not understand that task name. Try a plain name like lint, or "script dev".',
      );
    }
  });
  register('confirmRunTask', () =>
    void taskVoiceHandlers.confirmRunTask(speak),
  );
  register('cancelRunTask', () =>
    void taskVoiceHandlers.cancelRunTask(speak),
  );
  register('stopTask', async (...args: unknown[]) => {
    const name = typeof args[0] === 'string' ? args[0] : undefined;
    await taskVoiceHandlers.stopTask(name?.trim() || undefined, speak);
  });
  register('addCommentAbove', async (...args: unknown[]) => {
    const text =
      typeof args[0] === 'string' && args[0].trim()
        ? args[0]
        : await vscode.window.showInputBox({
            prompt: 'Comment to add above this line',
            placeHolder: 'fix this later',
          });
    if (text?.trim()) {
      await docsVoiceHandlers.addCommentAbove(text.trim(), speak);
    }
  });
  register('addTodo', async (...args: unknown[]) => {
    const text =
      typeof args[0] === 'string'
        ? args[0]
        : await vscode.window.showInputBox({
            prompt: 'TODO to add above this line (leave empty for a bare TODO)',
            placeHolder: 'fix the token check',
          });
    if (text !== undefined) {
      await docsVoiceHandlers.addTodo(text.trim() || undefined, speak);
    }
  });
  register('listTodos', () => void docsVoiceHandlers.listTodos('file', speak));
  register('listTodosInWorkspace', () =>
    void docsVoiceHandlers.listTodos('workspace', speak),
  );
  register('addDocstring', () => void docsVoiceHandlers.addDocstring(speak));
  register('selectThisLine', () =>
    void selectEditHandlers.selectThisLine(speak),
  );
  register('selectThisFunction', () =>
    void selectEditHandlers.selectThisFunction(speak),
  );
  register('selectThisBlock', () =>
    void selectEditHandlers.selectThisBlock(speak),
  );
  register('deleteLine', () =>
    void selectEditHandlers.proposeDeleteLine(speak),
  );
  register('confirmDeleteLine', () =>
    void selectEditHandlers.confirmDeleteLine(speak),
  );
  register('cancelDeleteLine', () =>
    void selectEditHandlers.cancelDeleteLine(speak),
  );
  register('duplicateLine', () =>
    void selectEditHandlers.duplicateLine(speak),
  );
  register('moveLineUp', () =>
    void selectEditHandlers.moveLine('up', speak),
  );
  register('moveLineDown', () =>
    void selectEditHandlers.moveLine('down', speak),
  );
  register('toggleComment', () =>
    void selectEditHandlers.toggleComment(speak),
  );
  register('indentLines', () =>
    void selectEditHandlers.indentOrOutdent('indent', speak),
  );
  register('outdentLines', () =>
    void selectEditHandlers.indentOrOutdent('outdent', speak),
  );
  register('listOpenTabs', () => void tabVoiceHandlers.listOpenTabs(speak));
  register('switchTab', async (...args: unknown[]) => {
    const given = typeof args[0] === 'string' ? args[0] : undefined;
    const input =
      given?.trim() ||
      (await vscode.window.showInputBox({
        prompt: 'Tab to switch to (name or number from the spoken list)',
        placeHolder: 'auth, or 2',
      }));
    if (!input?.trim()) {
      return;
    }
    // Reuse the voice parser so typed and spoken targets agree.
    const intent = parser.parseVoiceCommand(`switch to tab ${input.trim()}`);
    if (intent.type === 'switchTab') {
      await tabVoiceHandlers.switchTab(intent.name, intent.index, speak);
    }
  });
  register('nextTab', () => void tabVoiceHandlers.stepTab('next', speak));
  register('previousTab', () =>
    void tabVoiceHandlers.stepTab('previous', speak),
  );
  register('closeTab', async (...args: unknown[]) => {
    const given = typeof args[0] === 'string' ? args[0] : undefined;
    const input =
      given ??
      (await vscode.window.showInputBox({
        prompt:
          'Tab to close (name or number; empty closes the current tab, unsaved changes ask first)',
        placeHolder: 'auth, or 2',
      }));
    if (input === undefined) {
      return;
    }
    if (!input.trim()) {
      await tabVoiceHandlers.closeTab(undefined, undefined, speak);
      return;
    }
    const intent = parser.parseVoiceCommand(`close tab ${input.trim()}`);
    if (intent.type === 'closeTab') {
      await tabVoiceHandlers.closeTab(intent.name, intent.index, speak);
    }
  });
  register('confirmCloseTab', () =>
    void tabVoiceHandlers.confirmCloseTab(speak),
  );
  register('cancelCloseTab', () =>
    void tabVoiceHandlers.cancelCloseTab(speak),
  );
  register('splitEditorRight', () =>
    void tabVoiceHandlers.splitEditor('right', speak),
  );
  register('splitEditorDown', () =>
    void tabVoiceHandlers.splitEditor('down', speak),
  );
  register('focusOtherEditorGroup', () =>
    void tabVoiceHandlers.focusOtherGroup(speak),
  );
  register('readForBraille', () => void braille.readForBraille(speak));
  register('showBraille', () => void braille.showBraille(speak));
  register('braillePanForward', () => void braille.panBraille('forward', speak));
  register('braillePanBack', () => void braille.panBraille('back', speak));
  register('brailleRouteToCell', async (...args: unknown[]) => {
    const n = args[0];
    const cell =
      typeof n === 'number'
        ? n
        : Number(
            await vscode.window.showInputBox({
              prompt: 'Braille cell number (1-based, in the visible window)',
              placeHolder: '5',
            }),
          );
    if (Number.isInteger(cell) && cell >= 1) {
      await braille.routeBrailleCursorToCell(cell, speak);
    }
  });
  register('openFile', async (...args: unknown[]) => {
    const name = args[0];
    const query =
      typeof name === 'string' && name.trim()
        ? name
        : await vscode.window.showInputBox({
            prompt: 'File to open (partial name is fine)',
            placeHolder: 'auth',
          });
    if (query?.trim()) {
      await cmd.openFileByName(query, speak, context.workspaceState);
    }
  });
  register('runTests', () => void cmd.runTask('test', speak));
  register('tddTestFunction', () => void tdd.testThisFunction(speak));
  register('tddRunAndFix', () => void tdd.runTestsAndFix(speak));
  register('tddFixFailure', () =>
    void tdd.fixThisFailure(speak, { terminalReader, museSecrets: context.secrets }),
  );
  register('tddConfirmFix', () => void tdd.confirmTddFix(speak));
  register('tddCancelFix', () => void tdd.cancelTddFix(speak));
  register('build', () => void taskVoiceHandlers.runBuildTask(speak));
  register('run', () => void cmd.runTask('run', speak));
  register('teachCommand', () => void startTeachSession());
  register('listCommands', () => void cmd.listMacros(speak, {}));
  register('help', () => void speak(helpModule.formatHelp()));
  register('sessionRecap', () => void cmd.sessionRecap(speak));
  register('undoHistory', () => void cmd.undoHistory(speak));
  register('undo', () => void cmd.undoEdit(speak));
  register('redo', () => void cmd.redoEdit(speak));
  register('repeatLastAnnouncement', () =>
    void cmd.repeatLastAnnouncement(speak),
  );
  register('welcome', () => speakWelcomeReplay());
  register('startTutorial', () =>
    void tutorialHandlers.startTutorialLesson(speak, context.globalState),
  );
  register('nextTutorialLesson', () =>
    void tutorialHandlers.nextTutorialLesson(speak, context.globalState),
  );
  register('previousTutorialLesson', () =>
    void tutorialHandlers.previousTutorialLesson(speak, context.globalState),
  );
  register('repeatTutorialLesson', () =>
    void tutorialHandlers.repeatTutorialLesson(speak, context.globalState),
  );
  register('tutorialPractice', () =>
    void tutorialHandlers.tutorialPractice(speak, context.globalState),
  );
  register('tutorialProgress', () =>
    void tutorialHandlers.tutorialProgress(speak, context.globalState),
  );
  register('restartTutorial', () =>
    void tutorialHandlers.restartTutorialLesson(speak, context.globalState),
  );
  register('workspaceSummary', () =>
    void workspaceSummaryHandlers.workspaceSummary(speak),
  );
  register('addCursorAbove', () =>
    void multiCursorHandlers.addCursor('above', speak),
  );
  register('addCursorBelow', () =>
    void multiCursorHandlers.addCursor('below', speak),
  );
  register('selectAllOccurrencesAtCursor', () =>
    void multiCursorHandlers.selectAllOccurrencesAtCursor(speak),
  );
  register('cursorCount', () => void multiCursorHandlers.cursorCount(speak));
  register('collapseCursors', () =>
    void multiCursorHandlers.collapseCursors(speak),
  );
  register('foldThisFunction', () =>
    void foldHandlers.foldOrUnfold('fold', 'function', speak),
  );
  register('unfoldThisFunction', () =>
    void foldHandlers.foldOrUnfold('unfold', 'function', speak),
  );
  register('foldThisBlock', () =>
    void foldHandlers.foldOrUnfold('fold', 'block', speak),
  );
  register('unfoldThisBlock', () =>
    void foldHandlers.foldOrUnfold('unfold', 'block', speak),
  );
  register('foldAll', () => void foldHandlers.foldOrUnfold('fold', 'all', speak));
  register('unfoldAll', () =>
    void foldHandlers.foldOrUnfold('unfold', 'all', speak),
  );
  register('toggleFold', () => void foldHandlers.toggleFoldHere(speak));
  register('listFoldedRegions', () => void foldHandlers.listFoldedRegions(speak));
  register('readHover', () => void hoverHandlers.readHover(speak));
  register('goToDefinition', () =>
    void hoverHandlers.goToDefinition(undefined, speak),
  );
  register('peekDefinition', () =>
    void hoverHandlers.peekDefinition(undefined, speak),
  );
  register('findReferences', () =>
    void hoverHandlers.findReferences(undefined, speak),
  );
  register('goToMatchingBracket', () =>
    void structuralHandlers.goToMatchingBracket(speak),
  );
  register('selectInsideBrackets', () =>
    void structuralHandlers.selectInsidePair('any', speak),
  );
  register('selectInsideParentheses', () =>
    void structuralHandlers.selectInsidePair('parentheses', speak),
  );
  register('selectInsideBraces', () =>
    void structuralHandlers.selectInsidePair('braces', speak),
  );
  register('selectInsideQuotes', () =>
    void structuralHandlers.selectInsidePair('quotes', speak),
  );
  register('selectIncludingBrackets', () =>
    void structuralHandlers.selectIncludingPair('any', speak),
  );
  register('expandSelection', () =>
    void structuralHandlers.expandSelection(speak),
  );
  register('shrinkSelection', () =>
    void structuralHandlers.shrinkSelection(speak),
  );
  register('readParagraph', () =>
    void docReadHandlers.readParagraph('current', speak),
  );
  register('nextParagraph', () =>
    void docReadHandlers.readParagraph('next', speak),
  );
  register('previousParagraph', () =>
    void docReadHandlers.readParagraph('previous', speak),
  );
  register('readSentence', () =>
    void docReadHandlers.readSentence('current', speak),
  );
  register('nextSentence', () =>
    void docReadHandlers.readSentence('next', speak),
  );
  register('previousSentence', () =>
    void docReadHandlers.readSentence('previous', speak),
  );
  register('documentStats', () => void docReadHandlers.documentStats(speak));
  register('blameThisLine', () => void blameHandlers.blameThisLine(speak));
  register('blameLineWhenChanged', () =>
    void blameHandlers.blameThisLine(speak, 'en', true),
  );
  register('blameThisFunction', () =>
    void blameHandlers.blameThisFunction(speak),
  );
  register('listDataKeys', () => void jsonNavHandlers.listDataKeys(speak));
  register('goToDataKey', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Key to jump to in this JSON/YAML file',
      placeHolder: 'scripts',
    });
    if (text?.trim()) {
      await jsonNavHandlers.goToDataKey(text.trim(), speak);
    }
  });
  register('dataKeyValue', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Key whose value to read aloud (leave empty for the key at the cursor)',
      placeHolder: 'version',
    });
    if (text !== undefined) {
      await jsonNavHandlers.dataKeyValue(text.trim() || undefined, speak);
    }
  });
  register('dataWhereAmI', () => void jsonNavHandlers.dataWhereAmI(speak));
  register('nextDataKey', () =>
    void jsonNavHandlers.stepToDataKey('next', speak),
  );
  register('previousDataKey', () =>
    void jsonNavHandlers.stepToDataKey('previous', speak),
  );
  register('listImports', () => void importVoiceHandlers.listImports(speak));
  register('goToImport', () =>
    void importVoiceHandlers.goToImport(undefined, speak),
  );
  register('checkUnusedImports', () =>
    void importVoiceHandlers.checkUnusedImports(speak),
  );
  register('tableStats', () => void csvTableHandlers.csvStats(speak));
  register('readTableRow', () =>
    void csvTableHandlers.readCsvRow('current', speak),
  );
  register('nextTableRow', () =>
    void csvTableHandlers.readCsvRow('next', speak),
  );
  register('previousTableRow', () =>
    void csvTableHandlers.readCsvRow('previous', speak),
  );
  register('goToTableRow', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Data row to jump to in this CSV/TSV table (0 for the header)',
      placeHolder: '5',
    });
    if (text?.trim()) {
      const row = Number.parseInt(text.trim(), 10);
      if (Number.isInteger(row) && row >= 0) {
        await csvTableHandlers.goToCsvRow(row, speak);
      } else {
        await speak('That is not a row number. Type a number like 5.');
      }
    }
  });
  register('readTableColumn', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Column to read aloud in this CSV/TSV table',
      placeHolder: 'age',
    });
    if (text?.trim()) {
      await csvTableHandlers.readCsvColumn(text.trim(), speak);
    }
  });
  register('findTableRow', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Find a row by exact cell value, as column = value',
      placeHolder: 'city = Mumbai',
    });
    if (text?.trim()) {
      const split = text.indexOf('=');
      const column = split > 0 ? text.slice(0, split).trim() : '';
      const value = split > 0 ? text.slice(split + 1).trim() : '';
      if (column && value) {
        await csvTableHandlers.findCsvRow(column, value, speak);
      } else {
        await speak('Type it as column = value, like city = Mumbai.');
      }
    }
  });
  register('fileIndentationInfo', () =>
    void fileFormatHandlers.indentationInfo(speak),
  );
  register('fileLineEndingsInfo', () =>
    void fileFormatHandlers.lineEndingsInfo(speak),
  );
  register('fileInfo', () => void fileFormatHandlers.fileInfo(speak));
  register('convertIndentationToSpaces', () =>
    void fileFormatHandlers.proposeConversion('indentToSpaces', speak),
  );
  register('convertIndentationToTabs', () =>
    void fileFormatHandlers.proposeConversion('indentToTabs', speak),
  );
  register('convertLineEndingsToLf', () =>
    void fileFormatHandlers.proposeConversion('lineEndingsToLf', speak),
  );
  register('convertLineEndingsToCrlf', () =>
    void fileFormatHandlers.proposeConversion('lineEndingsToCrlf', speak),
  );
  register('trimTrailingWhitespace', () =>
    void fileFormatHandlers.proposeConversion('trimTrailingWhitespace', speak),
  );
  register('compareWithClipboard', () =>
    void compareHandlers.compareWithClipboard(speak),
  );
  register('compareWithOpenFile', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Open file to compare this file with (a name like auth works)',
      placeHolder: 'auth',
    });
    if (text?.trim()) {
      await compareHandlers.compareWithOpenFile(text.trim(), speak);
    }
  });
  register('nextDifference', () =>
    void compareHandlers.stepDifference('next', speak),
  );
  register('previousDifference', () =>
    void compareHandlers.stepDifference('previous', speak),
  );
  register('explainRegex', () => void regexHandlers.explainRegex(speak));
  register('testRegex', () => void regexHandlers.testRegex(speak));
  register('whatColourIsThis', () =>
    void colourHandlers.describeColourAtCursor(speak),
  );
  register('colourContrastWithWhite', () =>
    void colourHandlers.contrastWithWhiteOrBlack('white', speak),
  );
  register('colourContrastWithBlack', () =>
    void colourHandlers.contrastWithWhiteOrBlack('black', speak),
  );
  register('colourContrastBetween', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Two colours to compare for WCAG contrast',
      placeHolder: 'red and white, or #123456 and white',
    });
    if (text?.trim()) {
      const parts = text.split(/\s+(?:and|aur|और)\s+|\s*,\s*/i);
      if (parts.length === 2 && parts[0].trim() && parts[1].trim()) {
        await colourHandlers.contrastBetween(
          parts[0].trim(),
          parts[1].trim(),
          speak,
        );
      } else {
        await speak('Type two colours, like red and white.');
      }
    }
  });
  register('listColoursInFile', () =>
    void colourHandlers.listColoursInFile(speak),
  );
  register('explainVersionRange', () =>
    void semverHandlers.explainVersionRange(speak),
  );
  register('checkVersionRange', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Version to check against the range at the cursor',
      placeHolder: '1.5.0',
    });
    if (text?.trim()) {
      await semverHandlers.checkVersionRange(speak, text.trim());
    } else {
      await speak('Type a version, like 1.5.0.');
    }
  });
  register('latestAllowedVersion', () =>
    void semverHandlers.latestAllowedVersion(speak),
  );
  register('explainGoModule', () =>
    void manifestHandlers.explainGoModule(speak),
  );
  register('goVersionNeeded', () =>
    void manifestHandlers.goVersionNeeded(speak),
  );
  register('listGoDependencies', () =>
    void manifestHandlers.listGoDependencies(speak),
  );
  register('explainCargoFile', () =>
    void manifestHandlers.explainCargoFile(speak),
  );
  register('cargoVersionNeeded', () =>
    void manifestHandlers.cargoVersionNeeded(speak),
  );
  register('listRustDependencies', () =>
    void manifestHandlers.listRustDependencies(speak),
  );
  register('nodeVersionNeeded', () =>
    void runtimeHandlers.nodeVersionNeeded(speak),
  );
  register('runtimeVersionsNeeded', () =>
    void runtimeHandlers.runtimeVersionsNeeded(speak),
  );
  register('pinnedPythonVersion', () =>
    void runtimeHandlers.pinnedPythonVersion(speak),
  );
  register('explainMakefile', () =>
    void makefileHandlers.explainMakefile(speak),
  );
  register('listMakefileTargets', () =>
    void makefileHandlers.listMakefileTargets(speak),
  );
  register('explainMakefileTarget', async () => {
    const target = await vscode.window.showInputBox({
      prompt: 'Makefile target to explain aloud (make is not run)',
      placeHolder: 'build',
    });
    if (target?.trim()) {
      await makefileHandlers.explainMakefileTarget(speak, target.trim());
    } else {
      await speak('Type a target name, like build.');
    }
  });
  register('explainBazel', () => void bazelHandlers.explainBazel(speak));
  register('listBazelTargets', () =>
    void bazelHandlers.listBazelTargets(speak),
  );
  register('bazelTargetDeps', async () => {
    const target = await vscode.window.showInputBox({
      prompt: 'Bazel target whose deps to read aloud (bazel is not run)',
      placeHolder: 'app',
    });
    if (target?.trim()) {
      await bazelHandlers.bazelTargetDeps(speak, target.trim());
    } else {
      await speak('Type a target name, like app.');
    }
  });
  register('explainCMake', () => void cmakeHandlers.explainCMake(speak));
  register('listCMakeTargets', () =>
    void cmakeHandlers.listCMakeTargets(speak),
  );
  register('cmakeTargetLinks', async () => {
    const target = await vscode.window.showInputBox({
      prompt: 'CMake target whose libraries to read aloud (cmake is not run)',
      placeHolder: 'app',
    });
    if (target?.trim()) {
      await cmakeHandlers.cmakeTargetLinks(speak, target.trim());
    } else {
      await speak('Type a target name, like app.');
    }
  });
  register('explainConanfile', () =>
    void conanHandlers.explainConanfile(speak),
  );
  register('listConanDependencies', () =>
    void conanHandlers.listConanDependencies(speak),
  );
  register('explainVcpkgManifest', () =>
    void conanHandlers.explainVcpkgManifest(speak),
  );
  register('explainMavenPom', () =>
    void mavenHandlers.explainMavenPom(speak),
  );
  register('listMavenDependencies', () =>
    void mavenHandlers.listMavenDependencies(speak),
  );
  register('listMavenPlugins', () =>
    void mavenHandlers.listMavenPlugins(speak),
  );
  register('explainAirflowDag', () =>
    void airflowHandlers.explainAirflowDag(speak),
  );
  register('listAirflowDagTasks', () =>
    void airflowHandlers.listAirflowDagTasks(speak),
  );
  register('airflowTaskDependencies', async () => {
    const task = await vscode.window.showInputBox({
      prompt:
        'Airflow task whose dependencies to read aloud (Airflow is not run)',
      placeHolder: 'extract',
    });
    if (task?.trim()) {
      await airflowHandlers.airflowTaskDependencies(
        speak,
        task.trim(),
      );
    } else {
      await speak('Type a task name, like extract.');
    }
  });
  register('explainGitlabCi', () =>
    void gitlabCiHandlers.explainGitlabCi(speak),
  );
  register('listGitlabJobs', () =>
    void gitlabCiHandlers.listGitlabJobs(speak),
  );
  register('explainGitlabJob', async () => {
    const job = await vscode.window.showInputBox({
      prompt: 'GitLab job to explain aloud (no pipeline is triggered)',
      placeHolder: 'build',
    });
    if (job?.trim()) {
      await gitlabCiHandlers.explainGitlabJob(speak, job.trim());
    } else {
      await speak('Type a job name, like build.');
    }
  });
  register('explainPrecommitConfig', () =>
    void precommitHandlers.explainPrecommitConfig(speak),
  );
  register('listPrecommitHooks', () =>
    void precommitHandlers.listPrecommitHooks(speak),
  );
  register('precommitHooksOnCommit', () =>
    void precommitHandlers.precommitHooksOnCommit(speak),
  );
  register('explainCircleCi', () =>
    void circleCiHandlers.explainCircleCi(speak),
  );
  register('listCircleCiJobs', () =>
    void circleCiHandlers.listCircleCiJobs(speak),
  );
  register('explainCircleCiJob', async () => {
    const job = await vscode.window.showInputBox({
      prompt: 'CircleCI job to explain aloud (no pipeline is triggered)',
      placeHolder: 'build',
    });
    if (job?.trim()) {
      await circleCiHandlers.explainCircleCiJob(speak, job.trim());
    } else {
      await speak('Type a job name, like build.');
    }
  });
  register('explainAnsiblePlaybook', () =>
    void ansibleHandlers.explainAnsiblePlaybook(speak),
  );
  register('listAnsibleTasks', () =>
    void ansibleHandlers.listAnsibleTasks(speak),
  );
  register('listAnsibleRoles', () =>
    void ansibleHandlers.listAnsibleRoles(speak),
  );
  register('explainDbtProject', () =>
    void dbtHandlers.explainDbtProject(speak),
  );
  register('listDbtModels', () => void dbtHandlers.listDbtModels(speak));
  register('listDbtPackages', () =>
    void dbtHandlers.listDbtPackages(speak),
  );
  register('explainJenkinsfile', () =>
    void jenkinsHandlers.explainJenkinsfile(speak),
  );
  register('listJenkinsStages', () =>
    void jenkinsHandlers.listJenkinsStages(speak),
  );
  register('explainJenkinsStage', async () => {
    const stage = await vscode.window.showInputBox({
      prompt: 'Jenkins stage to explain aloud (Jenkins is not run)',
      placeHolder: 'Build',
    });
    if (stage?.trim()) {
      await jenkinsHandlers.explainJenkinsStage(speak, stage.trim());
    } else {
      await speak('Type a stage name, like Build.');
    }
  });
  register('explainAzurePipeline', () =>
    void azureHandlers.explainAzurePipeline(speak),
  );
  register('listAzureJobs', () => void azureHandlers.listAzureJobs(speak));
  register('explainAzureJob', async () => {
    const job = await vscode.window.showInputBox({
      prompt: 'Azure job to explain aloud (no pipeline is triggered)',
      placeHolder: 'build',
    });
    if (job?.trim()) {
      await azureHandlers.explainAzureJob(speak, job.trim());
    } else {
      await speak('Type a job name, like build.');
    }
  });
  register('explainGradle', () => void gradleHandlers.explainGradle(speak));
  register('listGradleDependencies', () =>
    void gradleHandlers.listGradleDependencies(speak),
  );
  register('listGradleTasks', () =>
    void gradleHandlers.listGradleTasks(speak),
  );
  register('explainSbt', () => void sbtHandlers.explainSbt(speak));
  register('listSbtDependencies', () =>
    void sbtHandlers.listSbtDependencies(speak),
  );
  register('sbtScalaVersion', () =>
    void sbtHandlers.sbtScalaVersion(speak),
  );
  register('explainPyproject', () =>
    void pyprojectHandlers.explainPyproject(speak),
  );
  register('pythonVersionNeeded', () =>
    void pyprojectHandlers.pythonVersionNeeded(speak),
  );
  register('listPythonDependencies', () =>
    void pyprojectHandlers.listPythonDependencies(speak),
  );
  register('explainTsconfig', () =>
    void tsconfigHandlers.explainTsconfig(speak),
  );
  register('tsconfigStrict', () =>
    void tsconfigHandlers.tsconfigStrictStatus(speak),
  );
  register('tsconfigTarget', () =>
    void tsconfigHandlers.tsconfigTargetStatus(speak),
  );
  register('explainCron', () => void cronHandlers.explainCron(speak));
  register('cronNextRuns', () => void cronHandlers.cronNextRuns(speak));
  register('explainSql', () => void sqlHandlers.explainSql(speak));
  register('sqlTables', () => void sqlHandlers.sqlTables(speak));
  register('sqlDestructive', () => void sqlHandlers.sqlDestructive(speak));
  register('explainWorkflow', () =>
    void actionsHandlers.explainWorkflow(speak),
  );
  register('workflowJobs', () => void actionsHandlers.workflowJobs(speak));
  register('workflowTriggers', () =>
    void actionsHandlers.workflowTriggers(speak),
  );
  register('listEnvKeys', () => void envHandlers.listEnvKeys(speak));
  register('checkEnvKey', async () => {
    const key = await vscode.window.showInputBox({
      prompt: 'Env key name to check (the value is never read aloud)',
      placeHolder: 'DATABASE_URL',
    });
    if (key?.trim()) {
      await envHandlers.checkEnvKey(key.trim(), speak);
    } else {
      await speak('Type a key name, like DATABASE_URL.');
    }
  });
  register('compareEnvExample', () =>
    void envHandlers.compareEnvExample(speak),
  );
  register('listEnvFiles', () => void envHandlers.listEnvFiles(speak));
  register('numberInHex', () =>
    void convertHandlers.describeNumberAtCursor(speak, 'en', 'hex'),
  );
  register('numberInBinary', () =>
    void convertHandlers.describeNumberAtCursor(speak, 'en', 'binary'),
  );
  register('numberInDecimal', () =>
    void convertHandlers.describeNumberAtCursor(speak, 'en', 'decimal'),
  );
  register('convertValueAloud', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Conversion to speak (a number base or a unit)',
      placeHolder: '255 to hex, ff hex to decimal, 90 minutes to hours',
    });
    if (text?.trim()) {
      await convertHandlers.convertTypedValue(text.trim(), speak);
    }
  });
  register('howManyBytesIsThis', () =>
    void convertHandlers.howManyBytesIsThis(speak),
  );
  register('whatIsThisTimestamp', () =>
    void convertHandlers.describeTimestampAtCursor(speak),
  );
  register('checkAccessibility', () =>
    void a11yHandlers.auditAccessibility(speak),
  );
  register('nextAccessibilityIssue', () =>
    void a11yHandlers.nextAccessibilityIssue(speak),
  );
  register('listHeadingsAndLandmarks', () =>
    void a11yHandlers.listHeadingsAndLandmarks(speak),
  );
  register('shortcutForActionAloud', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Action whose keyboard shortcut to speak',
      placeHolder: 'save, comment, go to definition, push to talk',
    });
    if (text?.trim()) {
      await keysHandlers.shortcutForAction(text.trim(), speak);
    }
  });
  register('listShortcutsAloud', async () => {
    const text = await vscode.window.showInputBox({
      prompt:
        'Shortcut category to list (blank for all categories)',
      placeHolder: 'editing, navigation, debugging, terminal',
    });
    if (text !== undefined) {
      await keysHandlers.listShortcuts(text.trim() || undefined, speak);
    }
  });
  register('checkKeybindingConflictsAloud', () =>
    void keyConflictsHandlers.checkKeybindingConflicts(speak),
  );
  register('whichShortcutsConflictAloud', () =>
    void keyConflictsHandlers.whichShortcutsConflict(speak),
  );
  register('whatIsBoundToKeyAloud', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Key to look up (blank lists chord shortcuts)',
      placeHolder: 'ctrl alt space',
    });
    if (text !== undefined) {
      await keyConflictsHandlers.whatIsBoundToKey(
        speak,
        text.trim() || undefined,
      );
    }
  });
  register('explainDockerfile', () =>
    void dockerHandlers.explainDockerfile(speak),
  );
  register('dockerBaseImage', () =>
    void dockerHandlers.dockerBaseImage(speak),
  );
  register('dockerPorts', () => void dockerHandlers.dockerPorts(speak));
  register('checkDockerfile', () =>
    void dockerHandlers.checkDockerfile(speak),
  );
  register('readCoverageAloud', () =>
    void coverageHandlers.readCoverageSummary(speak),
  );
  register('coverageOfThisFileAloud', () =>
    void coverageHandlers.readCoverageThisFile(speak),
  );
  register('filesWithNoCoverageAloud', () =>
    void coverageHandlers.readCoverageNoFiles(speak),
  );
  register('explainTestResultsAloud', () =>
    void testResultsFileHandlers.explainTestResultsFile(speak),
  );
  register('failedTestsInResultsFileAloud', () =>
    void testResultsFileHandlers.failedTestsInResultsFile(speak),
  );
  register('slowestTestsInResultsFileAloud', () =>
    void testResultsFileHandlers.slowestTestsInResultsFile(speak),
  );
  register('stashCountAloud', () =>
    void stashHandlers.listStashes(speak, 'en', true),
  );
  register('showStashAloud', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Stash number to read aloud (0 is the newest; read-only)',
      placeHolder: '0',
    });
    if (text === undefined) {
      return;
    }
    const index = text.trim() === '' ? 0 : Number(text.trim());
    if (!Number.isInteger(index) || index < 0) {
      await speak(
        'That is not a stash number. Say a whole number, like 0 for the newest stash.',
      );
      return;
    }
    await stashHandlers.showStash(speak, index);
  });
  register('licenseSummaryAloud', () =>
    void licenseHandlers.readLicenseSummary(speak),
  );
  register('dependencyLicensesAloud', () =>
    void licenseHandlers.readDependencyLicenses(speak),
  );
  register('isThisFileIgnoredAloud', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'File or folder to check (blank for the open file)',
      placeHolder: '.env, node_modules, dist',
    });
    if (text !== undefined) {
      await gitignoreHandlers.checkFileIgnored(
        speak,
        text.trim() || undefined,
      );
    }
  });
  register('whatGitignoreCoversAloud', () =>
    void gitignoreHandlers.readGitignoreSummary(speak),
  );
  register('checkTrackedSecretsAloud', () =>
    void gitignoreHandlers.checkTrackedSecrets(speak),
  );
  register('howDoesGitTreatThisFileAloud', () =>
    void gitattributesHandlers.readFileAttributes(speak),
  );
  register('explainGitattributesAloud', () =>
    void gitattributesHandlers.explainGitattributes(speak),
  );
  register('whichFilesUseGitLfsAloud', () =>
    void gitattributesHandlers.readLfsPatterns(speak),
  );
  register('whoOwnsThisFileAloud', () =>
    void codeownersHandlers.whoOwnsThisFile(speak),
  );
  register('listCodeOwnersAloud', () =>
    void codeownersHandlers.listCodeOwners(speak),
  );
  register('explainCodeownersAloud', () =>
    void codeownersHandlers.explainCodeowners(speak),
  );
  register('explainEditorconfigAloud', () =>
    void editorconfigHandlers.explainEditorconfig(speak),
  );
  register('editorconfigRulesForFileAloud', () =>
    void editorconfigHandlers.editorconfigRulesForFile(speak),
  );
  register('editorconfigIndentAloud', () =>
    void editorconfigHandlers.editorconfigIndent(speak),
  );
  register('listIssueTemplatesAloud', () =>
    void issueTemplateHandlers.listIssueTemplates(speak),
  );
  register('issueTemplateAskAloud', async () => {
    const name = await vscode.window.showInputBox({
      prompt: 'Issue template to read aloud (nothing is submitted)',
      placeHolder: 'bug report',
    });
    if (name?.trim()) {
      await issueTemplateHandlers.readIssueTemplateAsk(speak, name.trim());
    } else {
      await speak('Type a template name, like bug report.');
    }
  });
  register('pullRequestTemplateAskAloud', () =>
    void issueTemplateHandlers.readPullRequestTemplateAsk(speak),
  );
  register('explainTerraformAloud', () =>
    void terraformHandlers.explainTerraform(speak),
  );
  register('listTerraformResourcesAloud', () =>
    void terraformHandlers.listTerraformResources(speak),
  );
  register('terraformVariablesAloud', () =>
    void terraformHandlers.readTerraformVariables(speak),
  );
  register('explainPulumiProjectAloud', () =>
    void pulumiHandlers.explainPulumiProject(speak),
  );
  register('listPulumiStacksAloud', () =>
    void pulumiHandlers.listPulumiStacks(speak),
  );
  register('pulumiConfigAloud', () =>
    void pulumiHandlers.readPulumiConfig(speak),
  );
  register('explainPackerTemplateAloud', () =>
    void packerHandlers.explainPackerTemplate(speak),
  );
  register('listPackerProvisionersAloud', () =>
    void packerHandlers.listPackerProvisioners(speak),
  );
  register('packerVariablesAloud', () =>
    void packerHandlers.readPackerVariables(speak),
  );
  register('explainKubernetesManifestAloud', () =>
    void k8sHandlers.explainKubernetesManifest(speak),
  );
  register('kubernetesContainersAloud', () =>
    void k8sHandlers.kubernetesContainers(speak),
  );
  register('listKubernetesResourcesAloud', () =>
    void k8sHandlers.listKubernetesResources(speak),
  );
  register('explainHelmChartAloud', () =>
    void helmHandlers.explainHelmChart(speak),
  );
  register('helmChartValuesAloud', () =>
    void helmHandlers.helmChartValues(speak),
  );
  register('listHelmTemplatesAloud', () =>
    void helmHandlers.listHelmTemplates(speak),
  );
  register('explainKustomizationAloud', () =>
    void kustomizeHandlers.explainKustomization(speak),
  );
  register('kustomizationImagesAloud', () =>
    void kustomizeHandlers.kustomizationImages(speak),
  );
  register('kustomizationPatchesAloud', () =>
    void kustomizeHandlers.kustomizationPatches(speak),
  );
  register('explainSkaffoldConfigAloud', () =>
    void skaffoldHandlers.explainSkaffoldConfig(speak),
  );
  register('skaffoldArtifactsAloud', () =>
    void skaffoldHandlers.skaffoldArtifacts(speak),
  );
  register('skaffoldProfilesAloud', () =>
    void skaffoldHandlers.skaffoldProfiles(speak),
  );
  register('explainTiltfileAloud', () =>
    void tiltHandlers.explainTiltfile(speak),
  );
  register('tiltImagesAloud', () => void tiltHandlers.tiltImages(speak));
  register('tiltLocalResourcesAloud', () =>
    void tiltHandlers.tiltLocalResources(speak),
  );
  register('explainDaggerModuleAloud', () =>
    void daggerHandlers.explainDaggerModule(speak),
  );
  register('listDaggerFunctionsAloud', () =>
    void daggerHandlers.listDaggerFunctions(speak),
  );
  register('daggerModuleDependenciesAloud', () =>
    void daggerHandlers.daggerModuleDependencies(speak),
  );
  register('repairMisheardCommandAloud', () =>
    void intentRepairHandlers.repairMisheardCommand(speak),
  );
  register('listKnownMishearingsAloud', () =>
    void intentRepairHandlers.listKnownMishearings(speak),
  );
  register('explainCommandRepairAloud', () =>
    void intentRepairHandlers.explainCommandRepair(speak),
  );
  register('summariseFileIn30SecondsAloud', () =>
    void listenBudgetHandlers.summariseFileWithinBudget(speak, 30, 'en'),
  );
  register('continueSummaryAloud', () =>
    void listenBudgetHandlers.continueListenSummary(speak, 'en'),
  );
  register('listeningTimeAloud', () =>
    void listenBudgetHandlers.listeningTimeAloud(speak, 'auto', 'en'),
  );
  register('planWorkflowAloud', () =>
    void workflowPlanHandlers.planWorkflow(speak, undefined),
  );
  register('listWorkflowsAloud', () =>
    void workflowPlanHandlers.listWorkflows(speak),
  );
  register('workflowCapabilitiesAloud', () =>
    void workflowPlanHandlers.workflowCapabilities(speak, undefined),
  );
  register('explainFileComplexityAloud', () =>
    void complexityHandlers.explainFileComplexity(speak),
  );
  register('mostComplexFunctionAloud', () =>
    void complexityHandlers.mostComplexFunction(speak),
  );
  register('listComplexFunctionsAloud', () =>
    void complexityHandlers.listComplexFunctions(speak),
  );
  register('explainPublicApiAloud', () =>
    void apiSurfaceHandlers.explainPublicApi(speak),
  );
  register('listExportedFunctionsAloud', () =>
    void apiSurfaceHandlers.listExportedFunctions(speak),
  );
  register('whatIsDefaultExportAloud', () =>
    void apiSurfaceHandlers.whatIsDefaultExport(speak),
  );
  register('whichFilesHaveNoTestsAloud', () =>
    void testGapHandlers.whichFilesHaveNoTests(speak),
  );
  register('howMuchProjectHasTestsAloud', () =>
    void testGapHandlers.howMuchProjectHasTests(speak),
  );
  register('orphanTestsAloud', () =>
    void testGapHandlers.areThereOrphanTests(speak),
  );
  register('envVarsUsedAloud', () =>
    void envUsageHandlers.envVarsUsed(speak),
  );
  register('envVarsMissingFromExampleAloud', () =>
    void envUsageHandlers.envVarsMissingFromExample(speak),
  );
  register('documentedEnvVarsUnusedAloud', () =>
    void envUsageHandlers.documentedEnvVarsUnused(speak),
  );
  register('hotFilesAloud', () => void hotFilesHandlers.hotFilesAloud(speak));
  register('hotFoldersAloud', () =>
    void hotFilesHandlers.hotFoldersAloud(speak),
  );
  register('coChangeFilesAloud', () =>
    void hotFilesHandlers.coChangeFilesAloud(speak),
  );
  register('whatTestsAreInThisFileAloud', () =>
    void testNamesHandlers.whatTestsAreInThisFile(speak),
  );
  register('howManyTestsInThisFileAloud', () =>
    void testNamesHandlers.howManyTestsInThisFile(speak),
  );
  register('skippedOrFocusedTestsAloud', () =>
    void testNamesHandlers.skippedOrFocusedTestsHere(speak),
  );
  register('whatsNewAloud', () => void whatsNewHandlers.whatsNewAloud(speak));
  register('whatsNewForAreaAloud', () =>
    void whatsNewHandlers.whatsNewForAreaAloud(speak, undefined),
  );
  register('surpriseCommandAloud', () =>
    void whatsNewHandlers.surpriseCommandAloud(speak),
  );
  register('explainLockfileHealthAloud', () =>
    void lockHealthHandlers.explainLockfileHealth(speak),
  );
  register('duplicateLockPackagesAloud', () =>
    void lockHealthHandlers.duplicateLockPackages(speak),
  );
  register('installScriptPackagesAloud', () =>
    void lockHealthHandlers.installScriptPackages(speak),
  );
  register('seenThisErrorBeforeAloud', () =>
    void errorMemoryHandlers.checkSeenBefore(speak, undefined),
  );
  register('recurringErrorsAloud', () =>
    void errorMemoryHandlers.recurringErrors(speak),
  );
  register('forgetRememberedErrorsAloud', () =>
    void errorMemoryHandlers.forgetRememberedErrors(speak),
  );
  register('reviewDiffRisksAloud', () =>
    void diffRiskHandlers.reviewDiffRisks(speak),
  );
  register('diffRiskFlagsAloud', () =>
    void diffRiskHandlers.diffRiskFlags(speak),
  );
  register('biggestChangedFilesAloud', () =>
    void diffRiskHandlers.biggestChangedFilesAloud(speak),
  );
  register('whereWasIAloud', () =>
    void whereWasIHandlers.whereWasIAloud(speak),
  );
  register('openRightNowAloud', () =>
    void whereWasIHandlers.openRightNowAloud(speak),
  );
  register('needsAttentionAloud', () =>
    void whereWasIHandlers.needsAttentionAloud(speak),
  );
  register('draftReleaseNotesAloud', () =>
    void releaseNotesHandlers.draftReleaseNotes(speak),
  );
  register('newFeaturesSinceReleaseAloud', () =>
    void releaseNotesHandlers.newFeaturesSinceRelease(speak),
  );
  register('breakingChangesSinceReleaseAloud', () =>
    void releaseNotesHandlers.breakingChangesSinceRelease(speak),
  );
  register('explainNixFlakeAloud', () =>
    void nixHandlers.explainNixFlake(speak),
  );
  register('nixShellPackagesAloud', () =>
    void nixHandlers.nixShellPackages(speak),
  );
  register('listFlakeInputsAloud', () =>
    void nixHandlers.listFlakeInputs(speak),
  );
  register('explainVagrantfileAloud', () =>
    void vagrantHandlers.explainVagrantfile(speak),
  );
  register('vagrantPortsAloud', () =>
    void vagrantHandlers.vagrantPorts(speak),
  );
  register('vagrantProvisionersAloud', () =>
    void vagrantHandlers.vagrantProvisioners(speak),
  );
  register('explainDenoConfigAloud', () =>
    void denoHandlers.explainDenoConfig(speak),
  );
  register('listDenoTasksAloud', () =>
    void denoHandlers.listDenoTasks(speak),
  );
  register('denoImportsAloud', () => void denoHandlers.denoImports(speak));
  register('checkLinksInThisFileAloud', () =>
    void mdLinksHandlers.checkLinksInThisFile(speak),
  );
  register('nextBrokenLinkAloud', () =>
    void mdLinksHandlers.nextBrokenLink(speak),
  );
  register('readLatestChangelogAloud', () =>
    void changelogHandlers.readLatestChangelog(speak),
  );
  register('readChangelogVersionAloud', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Changelog version to read, or unreleased',
      placeHolder: '1.2.0',
    });
    if (text?.trim()) {
      await changelogHandlers.readChangelogVersion(speak, text.trim());
    } else {
      await speak('Type a version, like 1.2.0.');
    }
  });
  register('listChangelogVersionsAloud', () =>
    void changelogHandlers.listChangelogVersions(speak),
  );
  register('whatIsThisTokenAloud', () =>
    void tokenHandlers.identifyTokenAtCursor(speak),
  );
  register('exportSettings', () => void cmd.exportSettings(speak, {}));
  register('importSettings', () => void cmd.importSettings(speak, {}));
  register('forgetCommand', async () => {
    const phrase = await vscode.window.showInputBox({
      prompt: 'Which custom command should I forget? (its spoken phrase)',
      placeHolder: 'ship it',
    });
    if (phrase?.trim()) {
      await cmd.forgetMacro(phrase, speak, {});
    }
  });
  register('addBookmark', async () => {
    const name = await vscode.window.showInputBox({
      prompt: 'Bookmark name for this line (leave empty to name it after the file and line)',
      placeHolder: 'login start',
    });
    if (name === undefined) {
      return;
    }
    await bookmarkHandlers.addBookmark(name.trim() || undefined, speak, context.workspaceState);
  });
  register('goToBookmark', async () => {
    const name = await vscode.window.showInputBox({
      prompt: 'Bookmark to jump to (a unique part of its name works)',
      placeHolder: 'login',
    });
    if (name?.trim()) {
      await bookmarkHandlers.goToBookmark(name, speak, context.workspaceState);
    }
  });
  register('listBookmarks', () =>
    void bookmarkHandlers.listBookmarks(speak, context.workspaceState),
  );
  register('deleteBookmark', async () => {
    const name = await vscode.window.showInputBox({
      prompt: 'Bookmark to delete (leave empty for the bookmark on this line)',
      placeHolder: 'login',
    });
    if (name === undefined) {
      return;
    }
    await bookmarkHandlers.deleteBookmark(name.trim() || undefined, speak, context.workspaceState);
  });
  register('copyLine', () => void bookmarkHandlers.copyLine(speak));
  register('copySelection', () => void bookmarkHandlers.copySelection(speak));
  register('readClipboard', () => void bookmarkHandlers.readClipboard(speak));
  register('pasteClipboard', () => void bookmarkHandlers.pasteClipboard(speak));
  register('confirmPaste', () => void bookmarkHandlers.confirmPaste(speak));
  register('cancelPaste', () => void bookmarkHandlers.cancelPaste(speak));
  register('addNote', async () => {
    const text = await vscode.window.showInputBox({
      prompt: 'Note for this file and line (journaled in this workspace)',
      placeHolder: 'check the token expiry',
    });
    if (text === undefined) {
      return;
    }
    await noteHandlers.addNote(text.trim() || undefined, speak, context.workspaceState);
  });
  register('listNotes', () =>
    void noteHandlers.listNotes(undefined, speak, context.workspaceState),
  );
  register('readNote', async () => {
    const arg = await vscode.window.showInputBox({
      prompt: 'Note to read: its number, or a word it mentions (leave empty for the latest)',
      placeHolder: '3',
    });
    if (arg === undefined) {
      return;
    }
    const trimmed = arg.trim();
    const number = /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
    await noteHandlers.readNote(
      number !== undefined
        ? { number }
        : trimmed
          ? { keyword: trimmed }
          : { latest: true },
      speak,
      context.workspaceState,
    );
  });
  register('deleteNote', async () => {
    const arg = await vscode.window.showInputBox({
      prompt: 'Note to delete: its number, or a word it mentions (leave empty for the latest)',
      placeHolder: '3',
    });
    if (arg === undefined) {
      return;
    }
    const trimmed = arg.trim();
    const number = /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
    await noteHandlers.deleteNote(
      number !== undefined
        ? { number }
        : trimmed
          ? { keyword: trimmed }
          : { latest: true },
      speak,
      context.workspaceState,
    );
  });
  register('listFiles', () =>
    void fileExplorerHandlers.listEntries(speak),
  );
  register('listFolders', () =>
    void fileExplorerHandlers.listEntries(speak, { only: 'folders' }),
  );
  register('recentFiles', () =>
    void fileExplorerHandlers.listRecentFiles(speak, context.workspaceState),
  );
  register('openRecentFile', () =>
    void fileExplorerHandlers.openRecentFile(speak, context.workspaceState),
  );
  register('createFile', async () => {
    const name = await vscode.window.showInputBox({
      prompt:
        'New file name or project-relative path (you will be asked to confirm before it is created)',
      placeHolder: 'notes.md or src/helper.ts',
    });
    if (name?.trim()) {
      await fileExplorerHandlers.createFile(name.trim(), speak);
    }
  });
  register('renameFile', async () => {
    const newName = await vscode.window.showInputBox({
      prompt:
        'New name for this file (you will be asked to confirm before it is renamed)',
      placeHolder: 'login',
    });
    if (newName?.trim()) {
      await fileExplorerHandlers.renameFile(undefined, newName.trim(), speak);
    }
  });
  register('deleteFile', async () => {
    const name = await vscode.window.showInputBox({
      prompt:
        'File to move to the trash (leave empty for this file; you will be asked to confirm)',
      placeHolder: 'old-notes',
    });
    if (name === undefined) {
      return;
    }
    await fileExplorerHandlers.deleteFile(
      name.trim() || undefined,
      undefined,
      speak,
    );
  });
  register('confirmFileOperation', () =>
    void fileExplorerHandlers.confirmFileOperation(
      speak,
      context.workspaceState,
    ),
  );
  register('cancelFileOperation', () =>
    void fileExplorerHandlers.cancelFileOperation(speak),
  );
  register('showVoiceView', () =>
    void vscode.commands.executeCommand(
      'workbench.view.extension.blindCodersVoice',
    ),
  );

  log('Blind Coders activated.');
  // One-time migration of the legacy plain `blindCoders.apiKey`
  // setting into SecretStorage, then cache the stored key. Voice
  // entry points await the same promise, so nothing can speak (or
  // report "no key") before migration has run. Only the migration
  // status is logged — never the key.
  void Promise.all([voice.initialize(), ttsProbe]).then(([migration]) => {
    if (migration.status === 'migrated') {
      log('Gradium API key migrated from the legacy setting to SecretStorage; the plain setting was cleared.');
    } else if (
      migration.status === 'store-failed' ||
      migration.status === 'unreadable' ||
      migration.status === 'unavailable'
    ) {
      log(`Gradium API key migration: ${migration.status}. The legacy setting was kept so the next start can retry.`);
      void vscode.window.showWarningMessage(
        'Blind Coders: could not move your Gradium API key into secure storage. ' +
          'Run "Blind Coders: Set Gradium API Key" to store it safely, then remove blindCoders.apiKey from your settings.',
      );
    } else if (migration.status === 'clear-failed') {
      log('Gradium API key is in SecretStorage, but clearing the legacy plain setting failed; will retry next start.');
    }
    updateStatus();
    if (!voice!.hasKey()) {
      log(
        offlineTtsAvailable
          ? 'No Gradium API key configured — readback uses offline on-device speech.'
          : 'No Gradium API key configured — voice features will ask for one.',
      );
    }
    // First run only: a new user cannot discover the push-to-talk key,
    // "help", or which keys are optional from a silent editor. Mark
    // seen before speaking so a crash cannot loop the welcome, and
    // never speak it again — "getting started" replays it on demand.
    if (shouldSpeakWelcome(context.globalState.get(WELCOME_SEEN_KEY))) {
      void context.globalState.update(WELCOME_SEEN_KEY, true);
      // First launch must not look like plain VS Code: open the voice
      // sidebar so the panel (and hold-Space) is discoverable at once.
      void vscode.commands.executeCommand(
        'workbench.view.extension.blindCodersVoice',
      );
      void speak(
        formatWelcome({
          hasGradiumKey: voice!.hasKey(),
          offlineTtsAvailable,
        }),
      );
    }
  });
  // Keep the cached key in step: a Set/Clear in another window, or a
  // plain legacy copy pasted back into settings.json (migrate and
  // clear it again — clear text must not survive).
  context.subscriptions.push(
    context.secrets.onDidChange((event) => {
      if (event.key === GRADIUM_API_KEY_SECRET) {
        void voice?.refreshKey().then(() => updateStatus());
      }
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('blindCoders.largeText')) {
        sidebar?.setLargeText(
          vscode.workspace
            .getConfiguration('blindCoders')
            .get<boolean>('largeText', false),
        );
      }
      if (
        event.affectsConfiguration(
          `blindCoders.${LEGACY_GRADIUM_API_KEY_SETTING}`,
        )
      ) {
        void voice?.remigrateLegacyKey().then(() => updateStatus());
      }
    }),
  );
}

export function deactivate(): void {
  if (vadTimer) {
    clearTimeout(vadTimer);
  }
  terminalReader?.dispose();
  terminalReader = undefined;
  ifLazyLoaded(terminalVoiceHandlers, (m) => m.clearPendingTerminalVoice());
  ifLazyLoaded(testRunnerHandlers, (m) => m.clearPendingTestCommand());
  ifLazyLoaded(packageVoiceHandlers, (m) => m.clearPendingPackageInstall());
  ifLazyLoaded(taskVoiceHandlers, (m) => m.clearPendingRunTask());
  ifLazyLoaded(tabVoiceHandlers, (m) => m.clearPendingCloseTab());
  micHandle?.stop();
  sttSession?.stop();
  s2sSession?.stop();
  listening = false;
  startingListening = false;
  startingTranslation = false;
  offlineListening = false;
  offlinePcm = [];
  offlinePcmBytes = 0;
  translating = false;
  teachSession = undefined;
  sidebar = undefined;
  bookmarkStore = undefined;
  tutorialStore = undefined;
  ifLazyLoaded(bookmarkHandlers, (m) => m.clearPendingPaste());
  ifLazyLoaded(fileExplorerHandlers, (m) => m.clearPendingFileOperation());
  ifLazyLoaded(pairProgrammer, (m) => m.disposeIndexCache());
  speechQueue.stop();
  audioPlayer?.dispose();
}
