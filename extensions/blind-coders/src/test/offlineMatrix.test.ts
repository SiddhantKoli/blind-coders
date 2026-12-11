/**
 * Offline capability matrix unit tests — plain node:test, no VS Code host.
 * Run with: npm run test:unit   (after `npm run compile`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFLINE_MATRIX,
  formatOfflineMatrix,
  formatOfflineVoiceStatus,
  offlineMatrixMarkdown,
  stateWords,
} from '../offlineMatrix';

test('the matrix covers the three dependency classes', () => {
  const states = new Set(OFFLINE_MATRIX.map((r) => r.state));
  assert.ok(states.has('offline'));
  assert.ok(states.has('partial'));
  assert.ok(states.has('online'));
  // Every row names what it needs and says why, in plain words.
  for (const row of OFFLINE_MATRIX) {
    assert.ok(row.capability.length > 0, 'capability');
    assert.ok(row.needs.length > 0, `needs: ${row.capability}`);
    assert.ok(row.note.length > 0, `note: ${row.capability}`);
  }
});

test('explain commands are offline and Muse is online-only', () => {
  const explain = OFFLINE_MATRIX.find((r) =>
    r.capability.startsWith('Explain this function'),
  );
  assert.ok(explain);
  assert.equal(explain.state, 'offline');
  const muse = OFFLINE_MATRIX.find((r) =>
    r.capability.includes('Muse'),
  );
  assert.ok(muse);
  assert.equal(muse.state, 'online');
  assert.match(muse.needs, /Muse API key/);
  const translation = OFFLINE_MATRIX.find((r) =>
    r.capability.startsWith('Translation'),
  );
  assert.ok(translation);
  assert.equal(translation.state, 'online');
  assert.match(translation.needs, /Gradium/);
});

test('the local small model is partial: proven on Linux, not on Windows', () => {
  const local = OFFLINE_MATRIX.find((r) =>
    r.capability.startsWith('Local small language model'),
  );
  assert.ok(local);
  assert.equal(local.state, 'partial');
  assert.match(local.note, /Proven on Linux/);
  assert.match(local.note, /Not yet run on Windows/);
  assert.match(formatOfflineMatrix(), /Local small language model: partly works offline/);
});

test('formatOfflineMatrix counts the classes and names each capability', () => {
  const spoken = formatOfflineMatrix();
  assert.match(spoken, /Offline, 4 of 10 work fully, 3 partly, 3 need the internet\./);
  assert.match(spoken, /Voice commands \(open, go to, save, run, git, debug\): works offline/);
  assert.match(spoken, /Translation \(speak Hindi, hear English\): needs the internet/);
  assert.equal(formatOfflineMatrix([]), 'No capabilities listed.');
});

test('offlineMatrixMarkdown renders a table with one row per capability', () => {
  const md = offlineMatrixMarkdown();
  const lines = md.split('\n');
  assert.equal(lines[0], '| Capability | Works offline? | Needs | Note |');
  assert.equal(lines.length, OFFLINE_MATRIX.length + 2);
  assert.match(md, /\| Explain this function \/ explain this error \| works offline \|/);
  assert.match(md, /\| Local small language model \| partly works offline \|/);
});

test('stateWords covers every state', () => {
  assert.equal(stateWords('offline'), 'works offline');
  assert.equal(stateWords('partial'), 'partly works offline');
  assert.equal(stateWords('online'), 'needs the internet');
  assert.equal(stateWords('unproven'), 'not proven yet');
});

test('formatOfflineVoiceStatus reports live TTS and STT state', () => {
  const ready = formatOfflineVoiceStatus({
    ttsAvailable: true,
    ttsDetail: 'Windows SAPI via PowerShell',
    sttBinary: true,
    sttModel: true,
  });
  assert.match(ready, /Readback is available \(Windows SAPI via PowerShell\)/);
  assert.match(ready, /Offline commands are downloaded and ready/);
  const missing = formatOfflineVoiceStatus({
    ttsAvailable: false,
    ttsDetail: 'espeak-ng is not installed',
    sttBinary: false,
    sttModel: false,
  });
  assert.match(missing, /Readback is unavailable/);
  assert.match(missing, /not downloaded yet/);
  const unsupported = formatOfflineVoiceStatus({
    ttsAvailable: false,
    ttsDetail: 'no offline TTS',
    sttBinary: false,
    sttModel: false,
    sttUnsupported: 'no prebuilt whisper.cpp binary for darwin/arm64',
  });
  assert.match(unsupported, /unavailable here/);
  assert.equal(formatOfflineVoiceStatus(undefined), '');
});
