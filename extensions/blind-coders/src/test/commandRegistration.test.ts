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
  // The extraction above only sees register('…') with single quotes:
  // a double-quoted or computed registration would slip past it and
  // break parity silently, so every register( call must be captured.
  const registerCalls = extensionSource.match(/\bregister\(/g) ?? [];
  assert.equal(
    registerCalls.length,
    registered.length,
    'every register( call uses a single-quoted literal id',
  );
  // Palette titles are what a screen reader announces: unique and
  // uniformly prefixed, so no two entries sound identical.
  const titles: string[] = pkg.contributes.commands.map(
    (c: { title: string }) => c.title,
  );
  assert.equal(new Set(titles).size, titles.length, 'duplicate titles');
  for (const title of titles) {
    assert.ok(title.startsWith('Blind Coders: '), `title prefix: ${title}`);
  }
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

test('packaging: VSIX build compiles first and ships an icon', () => {
  // Without vscode:prepublish, `vsce package` on a clean checkout ships
  // a VSIX with no out/extension.js at all (main missing, dead on
  // install) and vsce does not error. Pin the compile hook, the PNG
  // icon (vsce rejects SVG icons), startup activation, and the Gemini
  // key command so packaging regressions fail here, not on a user PC.
  assert.match(
    pkg.scripts['vscode:prepublish'] ?? '',
    /compile/,
    'vscode:prepublish must compile TypeScript before packaging',
  );
  assert.ok(pkg.icon, 'manifest declares an icon');
  assert.match(pkg.icon, /\.png$/i, 'icon is a PNG (vsce rejects SVG)');
  assert.ok(
    fs.existsSync(path.join(EXT_ROOT, pkg.icon)),
    'icon file exists',
  );
  assert.ok(
    pkg.activationEvents.includes('onStartupFinished'),
    'extension activates on startup (voice sidebar + commands ready)',
  );
  assert.ok(
    pkg.contributes.commands.some(
      (c: { command: string; title: string }) =>
        c.command === 'blindCoders.setGeminiApiKey' &&
        c.title === 'Blind Coders: Set Gemini API Key',
    ),
    'Set Gemini API Key command is declared',
  );
  const ignore = fs.readFileSync(
    path.join(EXT_ROOT, '.vscodeignore'),
    'utf8',
  );
  for (const pattern of ['src/**', 'out/test/**', '**/*.map']) {
    assert.ok(
      ignore.split(/\r?\n/).includes(pattern),
      `.vscodeignore excludes ${pattern}`,
    );
  }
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
  // EVERY stated total must be the real one, not just one of them:
  // a stale "324 commands in total" left behind by a merge once sat
  // alongside correct counts and the includes() check above passed.
  // Counts wrap across lines, so collapse whitespace first.
  const flat = readme.replace(/\s+/g, ' ');
  const stated = [
    ...flat.matchAll(/(\d+) commands in total/g),
    ...flat.matchAll(/There are (\d+) commands/g),
  ].map((m) => Number(m[1]));
  assert.ok(stated.length > 0, 'README states a command total');
  for (const total of stated) {
    assert.equal(total, count, `stale README command total ${total}`);
  }
  // Every setting is documented by its exact name.
  for (const key of Object.keys(pkg.contributes.configuration.properties)) {
    assert.ok(readme.includes(key), `README documents ${key}`);
  }
  // Help and the welcome are discoverable from the README too.
  assert.match(readme, /Blind Coders: Help/);
  assert.match(readme, /getting started/);
});
