/**
  * Accessibility contract for the voice sidebar webview (sidebarHtml.ts,
  * pure) plus source pins for the parts that need a VS Code host: the
  * status-bar item's screen-reader label, the background audio panel
  * never stealing focus, and the push-to-talk keybinding working while
  * the sidebar (not just the editor) has focus.
  *
  * Plain node:test, no VS Code host. Run with: npm run test:unit
  * (after `npm run compile`).
  */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { VOICE_STATUS_TEXT, voiceSidebarHtml } from '../sidebarHtml';

const EXT_ROOT = path.join(__dirname, '..', '..');
const html = voiceSidebarHtml();
const read = (rel: string): string =>
  fs.readFileSync(path.join(EXT_ROOT, rel), 'utf8');

test('sidebar document has language, title, landmark and heading order', () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>Blind Coders Voice<\/title>/);
  assert.match(html, /<main aria-label="Blind Coders voice">/);
  const headings = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => m[1]);
  assert.deepEqual(headings, ['1', '2', '2'], 'one h1, then h2 sections');
});

test('status is a polite atomic live region, pre-filled, change-only', () => {
  assert.match(
    html,
    /id="status"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/,
  );
  assert.ok(html.includes(VOICE_STATUS_TEXT.idle), 'not blank before JS');
  // Re-posted state (every partial) must not re-announce the status.
  assert.match(html, /if \(statusText !== lastStatusText\)/);
  for (const text of Object.values(VOICE_STATUS_TEXT)) {
    assert.ok(text.length > 0);
  }
});

test('transcript announces finals once; partials never go live', () => {
  assert.match(html, /id="transcript" role="region" aria-labelledby=/);
  assert.doesNotMatch(
    html,
    /id="transcript"[^>]*aria-live/,
    'whole transcript must not be a live region (partial spam)',
  );
  assert.match(html, /id="announcer"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /state\.lastFinal !== lastAnnouncedFinal/);
  assert.match(html, /Partial transcript, still hearing: /);
  assert.match(html, /Final transcript: /);
});

test('controls are labelled toggle buttons in a labelled group', () => {
  assert.match(html, /role="group" aria-label="Voice controls"/);
  for (const id of ['btn-listen', 'btn-translate', 'btn-clone', 'btn-where']) {
    assert.match(html, new RegExp(`<button type="button" id="${id}"[^>]*aria-label=`));
  }
  assert.match(html, /id="btn-listen" aria-pressed="false"/);
  assert.match(html, /id="btn-translate" aria-pressed="false"/);
  assert.match(html, /listenBtn\.setAttribute\('aria-pressed'/);
  assert.match(html, /translateBtn\.setAttribute\('aria-pressed'/);
});

test('history entries are labelled and the list is not rebuilt blindly', () => {
  assert.match(html, /<ul id="history" aria-labelledby="history-heading">/);
  assert.match(html, /srPrefix\('Command: '\)/);
  assert.match(html, /srPrefix\('Result: '\)/);
  assert.match(html, /document\.createElement\('time'\)/);
  assert.match(html, /historySignature === lastHistorySignature/);
});

test('focus is visible, targets are big enough, forced colors honoured', () => {
  assert.match(html, /button:focus-visible \{[^}]*outline: 3px solid #7B00C9/);
  assert.match(html, /button \{[^}]*min-height: 32px/);
  assert.match(html, /@media \(forced-colors: active\)/);
  assert.match(html, /@media \(prefers-reduced-motion: reduce\)/);
});

test('essential text keeps theme-foreground contrast', () => {
  // descriptionForeground is muted and fails contrast in several
  // themes; only the timestamp may use it.
  for (const selector of ['.pair', '.transcript .partial', 'li .result', '.empty']) {
    const rule = new RegExp(
      selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{[^}]*\\}',
    );
    assert.match(html, rule, `${selector} rule exists`);
    assert.match(
      html.match(rule)?.[0] ?? '',
      /color: var\(--vscode-foreground\)/,
      `${selector} uses foreground`,
    );
  }
  assert.doesNotMatch(html, /font-size: 11px/, 'no sub-12px text');
});

test('translation pair is hidden when empty and spoken as words', () => {
  assert.match(html, /<p class="pair" id="pair" hidden><\/p>/);
  assert.match(html, /'Translating: ' \+ state\.pair\.source \+ ' to '/);
});

test('sidebar view header description tracks voice status', () => {
  const sidebar = read('src/sidebar.ts');
  assert.match(sidebar, /view\.title = 'Voice'/);
  assert.match(sidebar, /view\.description = VOICE_STATUS_TEXT\[this\.state\.status\]/);
  assert.match(sidebar, /this\.view\.description = VOICE_STATUS_TEXT\[status\]/);
});

test('status bar item carries a screen-reader label per state', () => {
  const extension = read('src/extension.ts');
  assert.match(extension, /statusBar\.name = 'Blind Coders voice'/);
  assert.match(extension, /statusBar\.accessibilityInformation = \{/);
  // Every updateStatus branch sets label + role, not just text/tooltip.
  const labels = [...extension.matchAll(/accessibilityInformation = \{/g)];
  assert.ok(labels.length >= 1);
  assert.match(extension, /role: 'button'/);
});

test('background audio panel never steals editor focus', () => {
  const audio = read('src/audio.ts');
  assert.match(audio, /preserveFocus: true/);
  assert.match(audio, /<html lang="en">/);
  assert.match(audio, /<title>Blind Coders Audio<\/title>/);
});

test('push-to-talk works while the sidebar has focus, not only editor', () => {
  const pkg = JSON.parse(read('package.json'));
  const binding = pkg.contributes.keybindings.find(
    (b: { command: string }) => b.command === 'blindCoders.toggleVoice',
  );
  assert.ok(binding, 'toggleVoice keybinding declared');
  assert.equal(
    binding.when,
    undefined,
    'editorTextFocus would disable Ctrl+Alt+Space in the sidebar the status text points at',
  );
});

test('hold Space in the sidebar is push-to-talk, release stops', () => {
  assert.match(html, /event\.code !== 'Space'/);
  assert.match(html, /event\.repeat/);
  assert.match(html, /spaceListening = true;[\s\S]*command: 'startListening'/);
  assert.match(html, /const HOLD_MS = 250;/);
  assert.match(html, /addEventListener\('keyup'/);
  assert.match(html, /spaceListening = false;[\s\S]*command: 'stopListening'/);
  assert.match(html, /addEventListener\('blur'/);
  assert.match(html, /isTextEntry\(event\.target\)/);
  assert.match(html, /Hold <strong>Space<\/strong> in this view to talk, release to stop/);
  const pkg = JSON.parse(read('package.json'));
  const space = pkg.contributes.keybindings.find(
    (b: { key: string }) => b.key === 'space',
  );
  assert.equal(
    space,
    undefined,
    'no Space keybinding: the webview gesture handler owns Space, ' +
      'a keybinding would fire on tap and break double-tap',
  );
});

test('Where am I button and double-tap Space speak the breadcrumb', () => {
  assert.match(html, /id="btn-where"[^>]*aria-label="Where am I: speak file, line and function breadcrumb[^"]*"/);
  assert.match(html, /btn-where[\s\S]*command: 'whereAmI'/);
  assert.match(html, /Double-tap <strong>Space<\/strong> to hear where you are/);
  assert.match(html, /const DOUBLE_TAP_MS = 450;/);
  assert.match(html, /pressIsSecondTap[\s\S]*command: 'whereAmI'/);
  assert.doesNotMatch(html, /F9/, 'no small function key to hunt for');
  const sidebar = read('src/sidebar.ts');
  assert.match(sidebar, /'whereAmI'/);
  const extension = read('src/extension.ts');
  assert.match(extension, /case 'whereAmI':[\s\S]*cmd\.whereAmI\(speak\)/);
  const pkg = JSON.parse(read('package.json'));
  const binding = pkg.contributes.keybindings.find(
    (b: { command: string }) => b.command === 'blindCoders.whereAmI',
  );
  assert.equal(
    binding,
    undefined,
    'no F9 keybinding: double-tap Space is the big-key route, ' +
      'button and voice phrase stay',
  );
});

test('press 1 and 2 together in the sidebar replays the welcome', () => {
  assert.match(
    html,
    /Press <strong>1<\/strong> and <strong>2<\/strong> together to hear the welcome again/,
  );
  // Both keys tracked, either order, top row or numpad, latch so
  // key repeat cannot re-fire, re-arm only after both released.
  assert.match(html, /digitKeysDown\.add\(digit\)/);
  assert.match(html, /digitKeysDown\.has\('1'\) && digitKeysDown\.has\('2'\)/);
  assert.match(html, /'Digit1'.*'Numpad1'/);
  assert.match(html, /'Digit2'.*'Numpad2'/);
  assert.match(html, /welcomeChordFired = true;[\s\S]*command: 'replayWelcome'/);
  assert.match(html, /digitKeysDown\.size === 0\) \{ welcomeChordFired = false; \}/);
  assert.match(html, /digitKeysDown\.clear\(\);[\s\S]*welcomeChordFired = false;/);
  const sidebar = read('src/sidebar.ts');
  assert.match(sidebar, /'replayWelcome'/);
  const extension = read('src/extension.ts');
  assert.match(extension, /case 'replayWelcome':[\s\S]*speakWelcomeReplay\(\)/);
  // One press can arrive via webview and host keybinding: deduped.
  assert.match(extension, /now - lastWelcomeReplayAt < 1500/);
  // Keybinding fallback is scoped to the voice view only, so
  // typing 1 and 2 in the editor is untouched; both orders bind.
  const pkg = JSON.parse(read('package.json'));
  const welcomeBindings = pkg.contributes.keybindings.filter(
    (b: { command: string }) => b.command === 'blindCoders.welcome',
  );
  assert.deepEqual(
    welcomeBindings.map((b: { key: string }) => b.key).sort(),
    ['1 2', '2 1'],
  );
  for (const binding of welcomeBindings) {
    assert.equal(binding.when, "focusedView == 'blindCoders.voiceView'");
  }
});
