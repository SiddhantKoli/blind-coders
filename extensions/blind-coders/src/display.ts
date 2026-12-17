/**
  * Voice display control (Phase 3, access stream).
  *
  * Every change goes through `vscode.workspace.getConfiguration` and is
  * confirmed aloud with the new value, so the user hears exactly what
  * changed. All settings are written at Global scope: display preferences
  * belong to the person, not the workspace.
  *
  * - High contrast: `workbench.colorTheme` to VS Code's built-in
  *   "Default High Contrast" theme. Turning it off restores the theme
  *   that was active before it was turned on (or "Default Dark Modern"
  *   when that is unknown).
  * - Text size: `editor.fontSize` up/down by 2, clamped to 6–72.
  * - Word wrap: `editor.wordWrap` on/off.
  * - Screen reader mode: `editor.accessibilitySupport` on/off — this is
  *   the setting that populates VS Code's accessibility tree, which is
  *   what a screen reader (and through it, a braille display) reads.
  *   See braille.ts for the honest limits of braille support.
  */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { FONT_SIZE_DEFAULT, nextFontSize } from './displayPure';
import { clampFontSize } from './settingsVoicePure';

export { nextFontSize } from './displayPure';
export {
  FONT_SIZE_STEP,
  FONT_SIZE_MIN,
  FONT_SIZE_MAX,
  FONT_SIZE_DEFAULT,
} from './displayPure';

/** VS Code's built-in high-contrast theme. */
export const HIGH_CONTRAST_THEME = 'Default High Contrast';
/** Fallback theme when the previous theme is unknown. */
export const DEFAULT_THEME = 'Default Dark Modern';
/** VS Code's built-in light theme, for "light theme" by voice. */
export const LIGHT_THEME = 'Default Light Modern';

/** Theme active before high contrast was turned on, for restore. */
let previousTheme: string | undefined;

/** Turn the high-contrast theme on or off, confirming the result aloud. */
export async function setHighContrast(
  on: boolean,
  speak: SpeakFn,
): Promise<void> {
  const config = vscode.workspace.getConfiguration('workbench');
  const current = config.get<string>('colorTheme', DEFAULT_THEME);
  if (on) {
    if (current === HIGH_CONTRAST_THEME) {
      await speak('High contrast is already on.');
      return;
    }
    previousTheme = current;
    await config.update(
      'colorTheme',
      HIGH_CONTRAST_THEME,
      vscode.ConfigurationTarget.Global,
    );
    await speak('High contrast on.');
    return;
  }
  if (current !== HIGH_CONTRAST_THEME) {
    // Not on: restoring a remembered theme here would override a theme
    // the user picked themselves since high contrast was last used.
    await speak('High contrast is already off.');
    return;
  }
  const restore = previousTheme ?? DEFAULT_THEME;
  previousTheme = undefined;
  await config.update(
    'colorTheme',
    restore,
    vscode.ConfigurationTarget.Global,
  );
  await speak(`High contrast off. Theme is ${restore}.`);
}

/** Make the editor text one step bigger or smaller, confirming the size. */
export async function adjustFontSize(
  direction: 'bigger' | 'smaller',
  speak: SpeakFn,
): Promise<void> {
  const config = vscode.workspace.getConfiguration('editor');
  const current = config.get<number>('fontSize', FONT_SIZE_DEFAULT);
  const next = nextFontSize(current, direction);
  await config.update(
    'fontSize',
    next,
    vscode.ConfigurationTarget.Global,
  );
  if (next === current) {
    await speak(
      `Text size is already at the ${direction === 'bigger' ? 'maximum' : 'minimum'}, ${next}.`,
    );
    return;
  }
  await speak(`Text size is now ${next}.`);
}

/**
 * Switch to the built-in dark or light theme by voice. Picking one
 * outright also forgets any remembered pre-high-contrast theme, so a
 * later "high contrast off" restores the default instead of undoing
 * this explicit choice.
 */
export async function setTheme(
  theme: 'dark' | 'light',
  speak: SpeakFn,
): Promise<void> {
  const target = theme === 'dark' ? DEFAULT_THEME : LIGHT_THEME;
  const config = vscode.workspace.getConfiguration('workbench');
  const current = config.get<string>('colorTheme', DEFAULT_THEME);
  previousTheme = undefined;
  await config.update(
    'colorTheme',
    target,
    vscode.ConfigurationTarget.Global,
  );
  await speak(
    current === target
      ? `${theme === 'dark' ? 'Dark' : 'Light'} theme is already on.`
      : `${theme === 'dark' ? 'Dark' : 'Light'} theme on. Theme is ${target}.`,
  );
}

/** Set the editor text to an absolute size, clamped to 6–72. */
export async function setFontSize(
  size: number,
  speak: SpeakFn,
): Promise<void> {
  const next = clampFontSize(size);
  const config = vscode.workspace.getConfiguration('editor');
  const current = config.get<number>('fontSize', FONT_SIZE_DEFAULT);
  await config.update(
    'fontSize',
    next,
    vscode.ConfigurationTarget.Global,
  );
  if (next !== size) {
    await speak(
      `Text size is ${next}, the ${size > next ? 'maximum' : 'minimum'} I can set.`,
    );
    return;
  }
  await speak(
    current === next
      ? `Text size is already ${next}.`
      : `Text size is now ${next}.`,
  );
}

/** Turn word wrap on or off. */
export async function setWordWrap(
  on: boolean,
  speak: SpeakFn,
): Promise<void> {
  await vscode.workspace
    .getConfiguration('editor')
    .update('wordWrap', on ? 'on' : 'off', vscode.ConfigurationTarget.Global);
  await speak(`Word wrap ${on ? 'on' : 'off'}.`);
}

/**
  * Turn screen-reader mode on or off (`editor.accessibilitySupport`).
  * On populates VS Code's accessibility tree, which is what NVDA, JAWS,
  * VoiceOver and Orca — and through them, a connected braille display —
  * read. Off returns to automatic detection.
  */
export async function setScreenReaderMode(
  on: boolean,
  speak: SpeakFn,
): Promise<void> {
  await vscode.workspace
    .getConfiguration('editor')
    .update(
      'accessibilitySupport',
      on ? 'on' : 'off',
      vscode.ConfigurationTarget.Global,
    );
  await speak(`Screen reader mode ${on ? 'on' : 'off'}.`);
}
