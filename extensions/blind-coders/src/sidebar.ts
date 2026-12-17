/**
  * Voice sidebar view — a real sidebar webview (activity bar) showing the
  * live voice state: listening/translating status, the current transcript
  * (partial + final), the active translation pair, and the last 10 commands
  * with their results.
  *
  * This replaces the background audio panel for status display: the audio
  * panel (audio.ts AudioPlayer) still owns speaker playback, but everything
  * the user needs to *see* about the voice session lives here, in one
  * place, with an aria-live transcript region for screen readers.
  *
  * Keyless behaviour: with no API key the view shows a "no API key" state
  * and explains where to set one. The view still renders and still records
  * simulated commands, so it is useful (and testable) without a key.
  */

import * as vscode from 'vscode';

export type VoiceStatus =
  | 'idle'
  | 'listening'
  | 'hearing'
  | 'translating'
  | 'no-key'
  | 'offline';

/** One dispatched command and what it did, for the history list. */
export interface CommandHistoryEntry {
  command: string;
  result: string;
  time: string;
}

export interface VoiceSidebarState {
  status: VoiceStatus;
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
  | 'cloneVoice';

const MAX_HISTORY = 10;

function sidebarHtml(): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-sideBar-background); margin: 0; padding: 12px; }
  h2 { font-size: 13px; margin: 0 0 8px; }
  .status { padding: 8px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; margin-bottom: 12px; }
  .status[data-status="listening"], .status[data-status="hearing"] { border-color: var(--vscode-progressBar-background); }
  .status[data-status="translating"] { border-color: var(--vscode-charts-blue); }
  .status[data-status="no-key"] { border-color: var(--vscode-errorForeground); }
  .pair { color: var(--vscode-descriptionForeground); margin-bottom: 12px; }
  .transcript { min-height: 48px; padding: 8px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; margin-bottom: 12px; white-space: pre-wrap; }
  .transcript .partial { color: var(--vscode-descriptionForeground); font-style: italic; }
  .buttons { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 4px; padding: 6px 10px; cursor: pointer; }
  button:hover { background: var(--vscode-button-hoverBackground); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 6px 0; border-top: 1px solid var(--vscode-panel-border); }
  li .cmd { font-weight: bold; }
  li .result { color: var(--vscode-descriptionForeground); }
  li .time { color: var(--vscode-descriptionForeground); font-size: 11px; }
  .empty { color: var(--vscode-descriptionForeground); }
</style>
</head>
<body>
  <div class="status" id="status" data-status="idle" role="status"></div>
  <div class="pair" id="pair"></div>
  <h2>Transcript</h2>
  <div class="transcript" id="transcript" aria-live="polite"></div>
  <div class="buttons">
    <button id="btn-listen">Start listening</button>
    <button id="btn-translate">Translate</button>
    <button id="btn-clone">Clone my voice</button>
  </div>
  <h2>Recent commands</h2>
  <ul id="history"></ul>
  <script>
    const vscode = acquireVsCodeApi();
    let state = null;
    const statusEl = document.getElementById('status');
    const pairEl = document.getElementById('pair');
    const transcriptEl = document.getElementById('transcript');
    const historyEl = document.getElementById('history');
    const listenBtn = document.getElementById('btn-listen');
    const translateBtn = document.getElementById('btn-translate');
    document.getElementById('btn-clone').addEventListener('click', () => {
      vscode.postMessage({ command: 'cloneVoice' });
    });
    listenBtn.addEventListener('click', () => {
      vscode.postMessage({ command: state && (state.status === 'listening' || state.status === 'hearing') ? 'stopListening' : 'startListening' });
    });
    translateBtn.addEventListener('click', () => {
      vscode.postMessage({ command: state && state.status === 'translating' ? 'stopTranslation' : 'startTranslation' });
    });
    function render() {
      if (!state) { return; }
      statusEl.dataset.status = state.status;
      statusEl.textContent = {
        'idle': 'Idle \\u2014 press Ctrl+Alt+Space to listen',
        'listening': 'Listening\\u2026',
        'hearing': 'Hearing you\\u2026',
        'translating': 'Translating speech\\u2026',
        'no-key': 'No Gradium API key \\u2014 run Blind Coders: Set Gradium API Key to use voice',
        'offline': 'Offline voice \\u2014 no API key, using on-device speech'
      }[state.status] || state.status;
      pairEl.textContent = state.pair ? ('Translating: ' + state.pair.source + ' \\u2192 ' + state.pair.target) : '';
      transcriptEl.textContent = '';
      if (state.lastFinal) {
        const fin = document.createElement('div');
        fin.textContent = state.lastFinal;
        transcriptEl.appendChild(fin);
      }
      if (state.partial) {
        const part = document.createElement('div');
        part.className = 'partial';
        part.textContent = state.partial;
        transcriptEl.appendChild(part);
      }
      if (!state.lastFinal && !state.partial) {
        transcriptEl.textContent = 'Nothing heard yet.';
      }
      listenBtn.textContent = (state.status === 'listening' || state.status === 'hearing') ? 'Stop listening' : 'Start listening';
      translateBtn.textContent = state.status === 'translating' ? 'Stop translating' : 'Translate';
      historyEl.textContent = '';
      if (state.history.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'empty';
        empty.textContent = 'No commands yet.';
        historyEl.appendChild(empty);
      }
      for (const entry of state.history) {
        const li = document.createElement('li');
        const cmd = document.createElement('div');
        cmd.className = 'cmd';
        cmd.textContent = entry.command;
        const result = document.createElement('div');
        result.className = 'result';
        result.textContent = entry.result;
        const time = document.createElement('div');
        time.className = 'time';
        time.textContent = entry.time;
        li.appendChild(cmd);
        li.appendChild(result);
        li.appendChild(time);
        historyEl.appendChild(li);
      }
    }
    window.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'state') {
        state = event.data.state;
        render();
      }
    });
  </script>
</body>
</html>`;
}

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
    view.webview.html = sidebarHtml();
    view.webview.onDidReceiveMessage((msg: { command?: string }) => {
      // Only the five known actions may cross from the webview;
      // anything else a compromised/buggy page posts is dropped.
      const allowed: VoiceSidebarAction[] = [
        'startListening',
        'stopListening',
        'startTranslation',
        'stopTranslation',
        'cloneVoice',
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

  setStatus(status: VoiceStatus): void {
    if (this.state.status === status) {
      return;
    }
    this.state.status = status;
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
