/**
 * Regression pins for the v0.2.2 real-Windows failures (2026-12-19):
 * 1. Sidebar showed "no data provider" — the view contribution was
 *    missing "type": "webview", so VS Code treated it as a tree view
 *    while the extension registered a WebviewViewProvider.
 * 2. Mic died with "Invalid or unexpected token" — the bundled
 *    sox.exe path was passed as node-record-lpcm16's `recorder`,
 *    which require()s that value as a JS module.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

const EXT_ROOT = path.join(__dirname, '..', '..');
const read = (rel: string): string =>
  fs.readFileSync(path.join(EXT_ROOT, rel), 'utf8');

test('voice view is contributed as a webview view', () => {
  const pkg = JSON.parse(read('package.json'));
  const views = pkg.contributes.views.blindCodersVoice;
  const voice = views.find((v: { id: string }) => v.id === 'blindCoders.voiceView');
  assert.ok(voice, 'voiceView contribution exists');
  assert.equal(voice.type, 'webview');
});

test('mic capture spawns recorder directly, never require()s its path', () => {
  const src = read('src/audio.ts');
  assert.doesNotMatch(src, /require\(['"]node-record-lpcm16['"]\)/);
  assert.match(src, /spawn\(recorder, recorderArgs\(recorder\)/);
  assert.match(src, /export function recorderArgs/);
});
