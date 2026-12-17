/**
 * Command-registration guard — package.json declarations must match
 * extension.ts registrations 1:1, so a command can never be declared
 * in the palette but dead, or registered but invisible. Also pins
 * the sidebar view id, the keybinding target, and the voice-setting
 * defaults shared with settingsSync.
 *
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEFAULT_VOICE_SETTINGS } from '../settingsSync';

const EXT_ROOT = path.join(__dirname, '..', '..');
const pkg = JSON.parse(
  fs.readFileSync(path.join(EXT_ROOT, 'package.json'), 'utf8'),
);
const extensionSource = fs.readFileSync(
  path.join(EXT_ROOT, 'src', 'extension.ts'),
  'utf8',
);
const sidebarSource = fs.readFileSync(
  path.join(EXT_ROOT, 'src', 'sidebar.ts'),
  'utf8',
);

test('every declared command is registered exactly once, and vice versa', () => {
  const declared: string[] = pkg.contributes.commands.map(
    (c: { command: string }) => c.command,
  );
  assert.equal(new Set(declared).size, declared.length, 'duplicate declarations');
  const registered = [...extensionSource.matchAll(/register\('([^']+)'/g)].map(
    (m) => `blindCoders.${m[1]}`,
  );
  assert.equal(
    new Set(registered).size,
    registered.length,
    'duplicate registrations',
  );
  assert.deepEqual(
    [...registered].sort(),
    [...declared].sort(),
    'package.json commands and extension.ts registrations differ',
  );
});

test('sidebar view id and keybinding match package.json', () => {
  const view = pkg.contributes.views.blindCodersVoice[0];
  assert.match(sidebarSource, new RegExp(`viewId = '${view.id}'`));
  const container = pkg.contributes.viewsContainers.activitybar[0];
  assert.equal(container.id, 'blindCodersVoice');
  assert.ok(
    fs.existsSync(path.join(EXT_ROOT, container.icon)),
    'activity bar icon exists',
  );
  for (const binding of pkg.contributes.keybindings) {
    assert.ok(
      pkg.contributes.commands.some(
        (c: { command: string }) => c.command === binding.command,
      ),
      `keybinding target ${binding.command} is declared`,
    );
  }
});

test('voice setting defaults in package.json match settingsSync', () => {
  const props = pkg.contributes.configuration.properties;
  for (const [key, value] of Object.entries(DEFAULT_VOICE_SETTINGS)) {
    assert.deepEqual(
      props[`blindCoders.${key}`]?.default,
      value,
      `default for blindCoders.${key}`,
    );
  }
  // Secrets and macros are user-settings only: a workspace
  // .vscode/settings.json must not inject a key or a macro.
  assert.equal(props['blindCoders.apiKey'].scope, 'application');
  assert.equal(props['blindCoders.macros'].scope, 'application');
  assert.equal(props['blindCoders.museBaseUrl'].scope, 'application');
});

test('README command count and settings match package.json', () => {
  const readme = fs.readFileSync(path.join(EXT_ROOT, 'README.md'), 'utf8');
  // The stated palette count must be the real one — a blind user
  // cannot count a menu to check it.
  const count = pkg.contributes.commands.length;
  assert.ok(
    readme.includes(`${count} commands`),
    `README states the real command count (${count})`,
  );
  // Every setting is documented by its exact name.
  for (const key of Object.keys(pkg.contributes.configuration.properties)) {
    assert.ok(readme.includes(key), `README documents ${key}`);
  }
  // Help and the welcome are discoverable from the README too.
  assert.match(readme, /Blind Coders: Help/);
  assert.match(readme, /getting started/);
});
