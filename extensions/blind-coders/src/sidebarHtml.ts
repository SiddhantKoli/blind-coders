/**
  * Voice sidebar markup — pure (no vscode import) so the accessibility
  * contract of the webview can be unit-tested without a VS Code host:
  * landmarks/headings, labelled controls with pressed state, a status
  * live region that only speaks on change, a final-transcript
  * announcer (partials never spam a screen reader), visible focus,
  * theme-foreground text (no low-contrast description colour for
  * essential content) and forced-colors support.
  */

export type VoiceStatus =
  | 'idle'
  | 'listening'
  | 'hearing'
  | 'translating'
  | 'no-key'
  | 'offline';

/** Human status line per state — also the sidebar view description. */
export const VOICE_STATUS_TEXT: Record<VoiceStatus, string> = {
  idle: 'Idle — hold Space here, or press Ctrl+Alt+Space, to listen',
  listening: 'Listening…',
  hearing: 'Hearing you…',
  translating: 'Translating speech…',
  'no-key':
    'No Gradium API key — run Blind Coders: Set Gradium API Key to use voice',
  offline: 'Offline voice — no API key, using on-device speech',
};

export function voiceSidebarHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Blind Coders Voice</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<style>
  /* Big purple mouse pointer (48px, white outline) for low-vision
     users who use a mouse with magnification — the stock pointer is
     easy to lose on white. Falls back to the normal pointer where
     custom cursors are unsupported. */
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-sideBar-background); margin: 0; padding: 12px; cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48'%3E%3Cpath d='M8 4 L42 27 L26 31 L35 45 L27 48 L18 34 L9 44 Z' fill='%237B00C9' stroke='%23FFFFFF' stroke-width='3' stroke-linejoin='round'/%3E%3C/svg%3E") 8 4, auto; }
  h1 { font-size: 13px; font-weight: 600; margin: 0 0 8px; }
  h2 { font-size: 13px; margin: 0 0 8px; }
  .status { padding: 8px; border: 2px solid var(--vscode-panel-border); border-radius: 6px; margin-bottom: 12px; font-weight: 600; }
  .status[data-status="listening"], .status[data-status="hearing"] { border-color: var(--vscode-progressBar-background); background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .status[data-status="translating"] { border-color: var(--vscode-charts-blue); }
  .status[data-status="no-key"] { border-color: var(--vscode-errorForeground); color: var(--vscode-errorForeground); }
  /* Essential text uses the theme foreground, never the muted
     description colour, so it keeps full contrast in every theme. */
  .pair { color: var(--vscode-foreground); margin: 0 0 12px; }
  .hint { color: var(--vscode-foreground); margin: 0 0 12px; }
  .transcript { min-height: 48px; padding: 8px; border: 2px solid var(--vscode-panel-border); border-radius: 6px; margin-bottom: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .transcript .partial { color: var(--vscode-foreground); font-style: italic; border-left: 3px solid var(--vscode-progressBar-background); padding-left: 6px; }
  .buttons { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  /* Each button its own dominant colour, so a low-vision user can
     find it by colour as well as by label. Every text/background
     pair is AAA (>= 7:1): white on blue/green/purple/red, black
     on gold. Pressed (listening/translating) turns red = stop. */
  button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: 3px solid #000000; border-radius: 6px; padding: 6px 12px; min-height: 32px; cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48'%3E%3Cpath d='M8 4 L42 27 L26 31 L35 45 L27 48 L18 34 L9 44 Z' fill='%237B00C9' stroke='%23FFFFFF' stroke-width='3' stroke-linejoin='round'/%3E%3C/svg%3E") 8 4, pointer; font: inherit; font-weight: 700; }
  #btn-listen { background: #0000CC; color: #FFFFFF; }
  #btn-listen:hover { background: #000099; }
  #btn-translate { background: #006400; color: #FFFFFF; }
  #btn-translate:hover { background: #004D00; }
  #btn-clone { background: #6A0DAD; color: #FFFFFF; }
  #btn-clone:hover { background: #520A87; }
  #btn-where { background: #FFD700; color: #000000; }
  #btn-where:hover { background: #FFC400; }
  #btn-listen[aria-pressed="true"], #btn-translate[aria-pressed="true"] { background: #B00020; color: #FFFFFF; }
  button:focus-visible { outline: 3px solid #7B00C9; outline-offset: 2px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 6px 0; border-top: 1px solid var(--vscode-panel-border); overflow-wrap: anywhere; }
  li .cmd { font-weight: bold; }
  li .result { color: var(--vscode-foreground); }
  li .time { color: var(--vscode-descriptionForeground); font-size: 12px; }
  .empty { color: var(--vscode-foreground); }
  .visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
  /* Large text (blindCoders.largeText): low-vision sizing for the
     whole sidebar — 20px text, taller touch targets, same layout. */
  body.large-text { font-size: 20px; line-height: 1.5; }
  body.large-text h1, body.large-text h2 { font-size: 22px; }
  body.large-text button { font-size: 20px; min-height: 48px; padding: 12px 18px; }
  body.large-text .transcript { min-height: 72px; }
  body.large-text li .time { font-size: 16px; }
  @media (forced-colors: active) {
    .status, .transcript, li { border-color: CanvasText; }
    button { border-color: ButtonText; forced-color-adjust: none; }
    button:focus-visible { outline-color: Highlight; }
    .transcript .partial { border-left-color: Highlight; }
  }
  @media (prefers-reduced-motion: reduce) {
    * { transition: none !important; animation: none !important; }
  }
</style>
</head>
<body>
<main aria-label="Blind Coders voice">
  <h1>Voice status</h1>
  <div class="status" id="status" data-status="idle" role="status" aria-live="polite" aria-atomic="true">${VOICE_STATUS_TEXT.idle}</div>
  <p class="pair" id="pair" hidden></p>
  <p class="hint">Hold <strong>Space</strong> in this view to talk, release to stop. Double-tap <strong>Space</strong> to hear where you are. Press <strong>1</strong> and <strong>2</strong> together to hear the welcome again.</p>
  <h2 id="transcript-heading">Transcript</h2>
  <div class="transcript" id="transcript" role="region" aria-labelledby="transcript-heading">Nothing heard yet.</div>
  <div class="visually-hidden" id="announcer" role="status" aria-live="polite" aria-atomic="true"></div>
  <div class="buttons" role="group" aria-label="Voice controls">
    <button type="button" id="btn-listen" aria-pressed="false" aria-label="Start listening for voice commands">Start listening</button>
    <button type="button" id="btn-translate" aria-pressed="false" aria-label="Start translating speech">Translate</button>
    <button type="button" id="btn-clone" aria-label="Clone my voice from a recording sample">Clone my voice</button>
    <button type="button" id="btn-where" aria-label="Where am I: speak file, line and function breadcrumb. Or double-tap Space in this view">Where am I</button>
  </div>
  <h2 id="history-heading">Recent commands</h2>
  <ul id="history" aria-labelledby="history-heading"><li class="empty">No commands yet.</li></ul>
</main>
  <script>
    const vscode = acquireVsCodeApi();
    let state = null;
    const statusEl = document.getElementById('status');
    const pairEl = document.getElementById('pair');
    const transcriptEl = document.getElementById('transcript');
    const announcerEl = document.getElementById('announcer');
    const historyEl = document.getElementById('history');
    const listenBtn = document.getElementById('btn-listen');
    const translateBtn = document.getElementById('btn-translate');
    // Last values actually written to live regions / the history list.
    // State is re-posted on every partial transcript; rewriting a live
    // region with the same text makes screen readers re-announce it,
    // and rebuilding the list drops a browsing user's place.
    let lastStatusText = statusEl.textContent;
    let lastPairText = '';
    let lastAnnouncedFinal = '';
    let lastHistorySignature = null;
    document.getElementById('btn-clone').addEventListener('click', () => {
      vscode.postMessage({ command: 'cloneVoice' });
    });
    document.getElementById('btn-where').addEventListener('click', () => {
      vscode.postMessage({ command: 'whereAmI' });
    });
    // One big blind-friendly key in this view: HOLD Space to talk
    // (release stops), DOUBLE-TAP Space to hear where you are.
    // A press only becomes push-to-talk after HOLD_MS, so a quick
    // tap never opens the mic; a second quick tap inside
    // DOUBLE_TAP_MS of the first tap's release speaks the
    // breadcrumb instead. Scoped to this webview only, so Space
    // still types normally in the editor. Buttons keep Enter
    // activation; Space is reserved for these two gestures here.
    const HOLD_MS = 250;
    const DOUBLE_TAP_MS = 450;
    let spaceDown = false;
    let spaceListening = false;
    let spaceTimer = null;
    let lastTapAt = 0;
    let pressIsSecondTap = false;
    function isTextEntry(target) {
      return !!target && (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' ||
        target.isContentEditable);
    }
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'Space' || event.repeat || spaceDown ||
          event.ctrlKey || event.altKey || event.metaKey ||
          isTextEntry(event.target)) { return; }
      event.preventDefault();
      spaceDown = true;
      pressIsSecondTap = lastTapAt > 0 &&
        Date.now() - lastTapAt <= DOUBLE_TAP_MS;
      spaceTimer = setTimeout(() => {
        spaceTimer = null;
        if (!spaceDown) { return; }
        // Held long enough: this is talking, not a tap.
        lastTapAt = 0;
        pressIsSecondTap = false;
        spaceListening = true;
        vscode.postMessage({ command: 'startListening' });
      }, HOLD_MS);
    });
    function releaseSpace() {
      if (!spaceDown) { return; }
      spaceDown = false;
      if (spaceTimer !== null) {
        clearTimeout(spaceTimer);
        spaceTimer = null;
      }
      if (spaceListening) {
        spaceListening = false;
        lastTapAt = 0;
        pressIsSecondTap = false;
        vscode.postMessage({ command: 'stopListening' });
        return;
      }
      // Quick tap: second one in the window = where am I.
      if (pressIsSecondTap) {
        pressIsSecondTap = false;
        lastTapAt = 0;
        vscode.postMessage({ command: 'whereAmI' });
      } else {
        lastTapAt = Date.now();
      }
    }
    window.addEventListener('keyup', (event) => {
      if (event.code !== 'Space') { return; }
      event.preventDefault();
      releaseSpace();
    });
    window.addEventListener('blur', () => {
      lastTapAt = 0;
      pressIsSecondTap = false;
      releaseSpace();
    });
    // Press 1 and 2 together (either order, top row or numpad) to
    // replay the welcome introduction. VS Code keybindings cannot
    // express two plain keys held at once, so this webview tracks
    // both keys itself; the scoped "1 2" / "2 1" keybindings in
    // package.json are the fallback if the host intercepts a key,
    // and the extension de-duplicates the two routes. The latch
    // fires once per chord, not on every key repeat, and only
    // re-arms after both keys are released.
    const digitKeysDown = new Set();
    let welcomeChordFired = false;
    function digitOf(event) {
      if (event.code === 'Digit1' || event.code === 'Numpad1') { return '1'; }
      if (event.code === 'Digit2' || event.code === 'Numpad2') { return '2'; }
      return null;
    }
    window.addEventListener('keydown', (event) => {
      const digit = digitOf(event);
      if (!digit || event.repeat || event.ctrlKey || event.altKey ||
          event.metaKey || isTextEntry(event.target)) { return; }
      event.preventDefault();
      digitKeysDown.add(digit);
      if (digitKeysDown.has('1') && digitKeysDown.has('2') &&
          !welcomeChordFired) {
        welcomeChordFired = true;
        vscode.postMessage({ command: 'replayWelcome' });
      }
    });
    window.addEventListener('keyup', (event) => {
      const digit = digitOf(event);
      if (!digit) { return; }
      event.preventDefault();
      digitKeysDown.delete(digit);
      if (digitKeysDown.size === 0) { welcomeChordFired = false; }
    });
    window.addEventListener('blur', () => {
      digitKeysDown.clear();
      welcomeChordFired = false;
    });
    listenBtn.addEventListener('click', () => {
      vscode.postMessage({ command: state && (state.status === 'listening' || state.status === 'hearing') ? 'stopListening' : 'startListening' });
    });
    translateBtn.addEventListener('click', () => {
      vscode.postMessage({ command: state && state.status === 'translating' ? 'stopTranslation' : 'startTranslation' });
    });
    function srPrefix(text) {
      const span = document.createElement('span');
      span.className = 'visually-hidden';
      span.textContent = text;
      return span;
    }
    function render() {
      if (!state) { return; }
      document.body.classList.toggle('large-text', !!state.largeText);
      statusEl.dataset.status = state.status;
      const statusText = {
        'idle': 'Idle \\u2014 hold Space here, or press Ctrl+Alt+Space, to listen',
        'listening': 'Listening\\u2026',
        'hearing': 'Hearing you\\u2026',
        'translating': 'Translating speech\\u2026',
        'no-key': 'No Gradium API key \\u2014 run Blind Coders: Set Gradium API Key to use voice',
        'offline': 'Offline voice \\u2014 no API key, using on-device speech'
      }[state.status] || state.status;
      if (statusText !== lastStatusText) {
        lastStatusText = statusText;
        statusEl.textContent = statusText;
      }
      const pairText = state.pair ? ('Translating: ' + state.pair.source + ' to ' + state.pair.target) : '';
      if (pairText !== lastPairText) {
        lastPairText = pairText;
        pairEl.textContent = pairText;
        pairEl.hidden = !pairText;
      }
      transcriptEl.textContent = '';
      if (state.lastFinal) {
        const fin = document.createElement('div');
        fin.appendChild(srPrefix('Final transcript: '));
        fin.appendChild(document.createTextNode(state.lastFinal));
        transcriptEl.appendChild(fin);
      }
      if (state.partial) {
        const part = document.createElement('div');
        part.className = 'partial';
        part.appendChild(srPrefix('Partial transcript, still hearing: '));
        part.appendChild(document.createTextNode(state.partial));
        transcriptEl.appendChild(part);
      }
      if (!state.lastFinal && !state.partial) {
        transcriptEl.textContent = 'Nothing heard yet.';
      }
      // Announce each final transcript once; partials are visible and
      // browsable but never pushed at a screen reader mid-utterance.
      if (state.lastFinal && state.lastFinal !== lastAnnouncedFinal) {
        lastAnnouncedFinal = state.lastFinal;
        announcerEl.textContent = 'Heard: ' + state.lastFinal;
      }
      if (!state.lastFinal) {
        lastAnnouncedFinal = '';
      }
      const listening = state.status === 'listening' || state.status === 'hearing';
      listenBtn.textContent = listening ? 'Stop listening' : 'Start listening';
      listenBtn.setAttribute('aria-pressed', String(listening));
      listenBtn.setAttribute('aria-label', listening ? 'Stop listening for voice commands' : 'Start listening for voice commands');
      const translating = state.status === 'translating';
      translateBtn.textContent = translating ? 'Stop translating' : 'Translate';
      translateBtn.setAttribute('aria-pressed', String(translating));
      translateBtn.setAttribute('aria-label', translating ? 'Stop translating speech' : 'Start translating speech');
      const historySignature = JSON.stringify(state.history);
      if (historySignature === lastHistorySignature) { return; }
      lastHistorySignature = historySignature;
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
        cmd.appendChild(srPrefix('Command: '));
        cmd.appendChild(document.createTextNode(entry.command));
        const result = document.createElement('div');
        result.className = 'result';
        result.appendChild(srPrefix('Result: '));
        result.appendChild(document.createTextNode(entry.result));
        const time = document.createElement('time');
        time.className = 'time';
        time.appendChild(srPrefix('at '));
        time.appendChild(document.createTextNode(entry.time));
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
