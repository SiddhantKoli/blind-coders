/**
  * Voice sidebar view — a real sidebar webview (activity bar) showing the
  * live voice state: listening/translating status, the current transcript
  * (partial + final), the active translation pair, and the last 10 commands
  * with their results.
  *
  * This replaces the background audio panel for status display: the audio
  * panel (audio.ts AudioPlayer) still owns speaker playback, but everything
  * the user needs to *see* about the voice session lives here, in one
  * place, with labelled controls, a status live region and a
  * final-transcript announcer for screen readers (see sidebarHtml.ts).
  *
  * Keyless behaviour: with no API key the view shows a "no API key" state
  * and explains where to set one. The view still renders and still records
  * simulated commands, so it is useful (and testable) without a key.
  */

import * as vscode from 'vscode';
import { VOICE_STATUS_TEXT, voiceSidebarHtml } from './sidebarHtml';
import type { VoiceStatus } from './sidebarHtml';

export type { VoiceStatus };

/** One dispatched command and what it did, for the history list. */
export interface CommandHistoryEntry {
  command: string;
  result: string;
  time: string;
}

export interface VoiceSidebarState {
  status: VoiceStatus;
  /** blindCoders.largeText — bigger sidebar text/buttons (low vision). */
  largeText?: boolean;
  /** Live partial transcript (what the recogniser hears right now). */
  partial: string;
  /** Most recent final transcript. */
  lastFinal: string;
  /** Active translation pair, e.g. { source: 'hi', target: 'en' }. */
  pair?: { source: string; target: string };
  history: CommandHistoryEntry[];
}

/** Actions the sidebar's buttons can ask the extension to run. */
export type VoiceSidebarAction =
  | 'startListening'
  | 'stopListening'
  | 'startTranslation'
  | 'stopTranslation'
  | 'cloneVoice'
  | 'whereAmI'
  | 'replayWelcome';

const MAX_HISTORY = 10;

/**
  * Owns the Voice sidebar view. extension.ts calls the set/add methods
  * on every state change; this class pushes the whole state to the webview
  * whenever it changes. Safe to call before the view is visible — state is
  * kept and sent when the view resolves.
  */
export class VoiceSidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewId = 'blindCoders.voiceView';

  private view: vscode.WebviewView | undefined;
  private state: VoiceSidebarState = {
    status: 'idle',
    largeText: false,
    partial: '',
    lastFinal: '',
    history: [],
  };

  constructor(
    private readonly onAction?: (action: VoiceSidebarAction) => void,
  ) {}

  resolveWebviewView(
    view: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = voiceSidebarHtml();
    // The view header is what a screen reader announces on entry:
    // keep its description in step with the live voice status.
    view.title = 'Voice';
    view.description = VOICE_STATUS_TEXT[this.state.status];
    view.webview.onDidReceiveMessage((msg: { command?: string }) => {
      // Only the known actions may cross from the webview;
      // anything else a compromised/buggy page posts is dropped.
      const allowed: VoiceSidebarAction[] = [
        'startListening',
        'stopListening',
        'startTranslation',
        'stopTranslation',
        'cloneVoice',
        'whereAmI',
        'replayWelcome',
      ];
      if (msg.command && allowed.includes(msg.command as VoiceSidebarAction)) {
        this.onAction?.(msg.command as VoiceSidebarAction);
      }
    });
    view.onDidDispose(() => {
      this.view = undefined;
    });
    this.postState();
  }

  /** Current state (for tests and for extension.ts status sync). */
  getState(): VoiceSidebarState {
    return {
      ...this.state,
      history: [...this.state.history],
      pair: this.state.pair ? { ...this.state.pair } : undefined,
    };
  }

  /** Reflect blindCoders.largeText in the webview (low-vision sizing). */
  setLargeText(on: boolean): void {
    if (this.state.largeText === on) {
      return;
    }
    this.state.largeText = on;
    this.postState();
  }

  setStatus(status: VoiceStatus): void {
    if (this.state.status === status) {
      return;
    }
    this.state.status = status;
    if (this.view) {
      this.view.description = VOICE_STATUS_TEXT[status];
    }
    this.postState();
  }

  /** Update the live transcript; a final segment also becomes lastFinal. */
  setTranscript(text: string, isFinal: boolean): void {
    if (isFinal) {
      this.state.lastFinal = text;
      this.state.partial = '';
    } else {
      this.state.partial = text;
    }
    this.postState();
  }

  clearTranscript(): void {
    this.state.partial = '';
    this.state.lastFinal = '';
    this.postState();
  }

  setTranslationPair(source: string, target: string): void {
    this.state.pair = { source, target };
    this.postState();
  }

  clearTranslationPair(): void {
    this.state.pair = undefined;
    this.postState();
  }

  /** Record a dispatched command and its spoken result (newest first). */
  addCommand(command: string, result: string): void {
    this.state.history.unshift({
      command,
      result,
      time: new Date().toLocaleTimeString(),
    });
    this.state.history = this.state.history.slice(0, MAX_HISTORY);
    this.postState();
  }

  private postState(): void {
    void this.view?.webview.postMessage({ type: 'state', state: this.state });
  }
}
