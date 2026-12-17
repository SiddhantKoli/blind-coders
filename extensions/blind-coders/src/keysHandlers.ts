/**
 * Keyboard shortcut reader — VS Code wiring for keysPure.ts.
 *
 * "What is the shortcut for save" answers from the curated Windows
 * table; "list shortcuts for editing" speaks a capped category
 * list. Blind Coders' own keybindings are read at runtime from
 * this extension's package.json contributes.keybindings (with
 * command titles from contributes.commands), so the push-to-talk
 * answer always matches the shipped binding instead of a copy in
 * code. Nothing here edits anything or presses any keys.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  formatAllCategories,
  formatCategoryShortcuts,
  formatShortcut,
  formatUnknownShortcut,
  lookupShortcut,
  mergeRuntimeKeybindings,
  resolveCategory,
  SHORTCUTS,
} from './keysPure';
import type {
  KeysLanguage,
  RuntimeKeybinding,
  ShortcutEntry,
} from './keysPure';

let cachedTable: ShortcutEntry[] | undefined;

/** Curated table overlaid with the real Blind Coders keybindings. */
function shortcutTable(): ShortcutEntry[] {
  if (cachedTable) {
    return cachedTable;
  }
  try {
    const extension =
      vscode.extensions.getExtension('SiddhantKoli.blind-coders') ??
      vscode.extensions.all.find(
        (candidate) => candidate.packageJSON?.name === 'blind-coders',
      );
    const contributes = extension?.packageJSON?.contributes;
    const titles = new Map<string, string>(
      (contributes?.commands ?? []).map(
        (command: { command: string; title: string }) => [
          command.command,
          command.title,
        ],
      ),
    );
    const bindings: RuntimeKeybinding[] = (
      contributes?.keybindings ?? []
    ).map((binding: { command: string; key?: string }) => ({
      command: binding.command,
      key: binding.key,
      title: titles.get(binding.command),
    }));
    cachedTable = mergeRuntimeKeybindings(bindings);
  } catch {
    // A malformed manifest read must never break the answer: the
    // curated table (with its push-to-talk fallback) still speaks.
    cachedTable = SHORTCUTS;
  }
  return cachedTable;
}

export async function shortcutForAction(
  action: string,
  speak: SpeakFn,
  language: KeysLanguage = 'en',
): Promise<void> {
  const entry = lookupShortcut(action, shortcutTable());
  await speak(
    entry
      ? formatShortcut(entry, language)
      : formatUnknownShortcut(action, language),
  );
}

export async function listShortcuts(
  category: string | undefined,
  speak: SpeakFn,
  language: KeysLanguage = 'en',
): Promise<void> {
  if (!category) {
    await speak(formatAllCategories(language, shortcutTable()));
    return;
  }
  const resolved = resolveCategory(category);
  if (!resolved) {
    await speak(
      language === 'hi'
        ? `"${category.trim().slice(0, 40)}" naam ki shortcut category meri list mein nahi hai. ${formatAllCategories(language, shortcutTable())}`
        : `I don't have a "${category.trim().slice(0, 40)}" shortcut category. ${formatAllCategories(language, shortcutTable())}`,
    );
    return;
  }
  await speak(
    formatCategoryShortcuts(resolved, language, shortcutTable()),
  );
}
