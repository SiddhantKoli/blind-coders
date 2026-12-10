/**
  * Extension-host smoke tests — run inside a real VS Code (headless via
  * xvfb). No API key, no mic: these verify activation and graceful
  * keyless behaviour, not live voice.
  */

import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Blind Coders extension', () => {
  test('activates without a Gradium API key', async () => {
    const ext = vscode.extensions.getExtension('SiddhantKoli.blind-coders');
    assert.ok(ext, 'extension not found');
    await ext.activate();
  });

  test('registers all voice commands', async () => {
    const cmds = await vscode.commands.getCommands();
    for (const id of [
      'blindCoders.startListening',
      'blindCoders.stopListening',
      'blindCoders.toggleVoice',
      'blindCoders.readSelection',
      'blindCoders.readErrors',
      'blindCoders.simulateVoiceCommand',
      'blindCoders.startTranslation',
      'blindCoders.stopTranslation',
    ]) {
      assert.ok(cmds.includes(id), `missing command ${id}`);
    }
  });

  test('read commands run without an open editor and without a key', async () => {
    await vscode.commands.executeCommand('blindCoders.readSelection');
    await vscode.commands.executeCommand('blindCoders.readErrors');
  });

  test('startListening refuses gracefully with no key', async () => {
    await vscode.commands.executeCommand('blindCoders.startListening');
  });
});
