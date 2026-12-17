/**
 * Tabs / editor windows by voice (loop 8, FEATURE Q).
 *
 * "List open files" reads every tab across every split, numbered;
 * "switch to tab auth" / "switch to tab 2" / "next tab" move focus
 * and read the landing back; "split editor right/down" and "focus
 * the other editor group" drive the windows themselves.
 *
 * Closing is the dangerous one. A clean tab closes at once. A tab
 * with unsaved changes is never closed on the first ask — and never
 * through VS Code's own visual "Save / Don't Save / Cancel" dialog,
 * which a blind user cannot see (tabGroups.close on a dirty tab
 * pops exactly that dialog). Instead the handler says what would
 * be lost and waits for a spoken yes, routed here by the pending
 * confirm registry; only then does it focus the tab and run
 * revert-and-close, which discards without a dialog. The proposal
 * expires after two minutes and is re-checked against the live tab
 * at confirm time, so a file saved (or closed) in the meantime is
 * reported as it now is, not as it was.
 *
 * Honest limit: text and diff tabs can be focused by voice.
 * Notebook, custom-editor and webview tabs are listed and can be
 * closed, but the VS Code API offers no way to activate one, so
 * switching to one says so instead of pretending.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';
import {
  describeTabLanding,
  formatAmbiguousTabs,
  formatTabList,
  matchTabByName,
  neighbourTab,
} from './tabVoicePure';
import type { TabInfo } from './tabVoicePure';

/** How long an unsaved-close proposal waits for its yes. */
export const CLOSE_TAB_CONFIRM_MS = 2 * 60 * 1000;

interface LiveTab {
  info: TabInfo;
  tab: vscode.Tab | undefined;
  uri: vscode.Uri | undefined;
  /** Text/diff tabs can be focused; the rest can only be listed/closed. */
  switchable: boolean;
  viewColumn: vscode.ViewColumn;
}

interface PendingClose {
  uriString: string | undefined;
  label: string;
  number: number;
  expiresAt: number;
}

let pending: PendingClose | undefined;

/** Drop any pending unsaved-close proposal (deactivation, tests). */
export function clearPendingCloseTab(): void {
  pending = undefined;
  clearPendingConfirm('closeTab');
}

function tabUri(tab: vscode.Tab): { uri?: vscode.Uri; switchable: boolean } {
  const input = tab.input;
  if (input instanceof vscode.TabInputText) {
    return { uri: input.uri, switchable: true };
  }
  if (input instanceof vscode.TabInputTextDiff) {
    return { uri: input.modified, switchable: true };
  }
  if (
    input instanceof vscode.TabInputCustom ||
    input instanceof vscode.TabInputNotebook
  ) {
    return { uri: input.uri, switchable: false };
  }
  if (input instanceof vscode.TabInputNotebookDiff) {
    return { uri: input.modified, switchable: false };
  }
  return { switchable: false };
}

/** Every open tab, flattened in spoken-number order. */
function collectTabs(): { tabs: LiveTab[]; groupCount: number } {
  const groups = vscode.window.tabGroups?.all ?? [];
  const tabs: LiveTab[] = [];
  groups.forEach((group, groupIndex) => {
    for (const tab of group.tabs) {
      const { uri, switchable } = tabUri(tab);
      const doc = uri
        ? vscode.workspace.textDocuments.find(
            (d) => d.uri.toString() === uri.toString(),
          )
        : undefined;
      tabs.push({
        info: {
          number: tabs.length + 1,
          group: groupIndex + 1,
          label: tab.label,
          pathLabel:
            uri && uri.scheme === 'file'
              ? vscode.workspace.asRelativePath(uri, false)
              : undefined,
          isActive: group.isActive && tab.isActive,
          isDirty: tab.isDirty || (doc?.isDirty ?? false),
          isPinned: tab.isPinned,
          isPreview: tab.isPreview,
        },
        tab,
        uri,
        switchable,
        viewColumn: group.viewColumn,
      });
    }
  });
  return { tabs, groupCount: groups.length };
}

/** "list open files" / "what tabs are open" */
export async function listOpenTabs(speak: SpeakFn): Promise<void> {
  const { tabs, groupCount } = collectTabs();
  await speak(formatTabList(tabs.map((t) => t.info), groupCount));
}

/**
 * Resolve a spoken name/number to a live tab, speaking the refusal
 * (out of range, ambiguous, no match) when it cannot. No name and
 * no number means the active tab.
 */
async function resolveTab(
  name: string | undefined,
  index: number | undefined,
  speak: SpeakFn,
): Promise<LiveTab | undefined> {
  const { tabs } = collectTabs();
  if (tabs.length === 0) {
    await speak('No tabs are open.');
    return undefined;
  }
  if (index !== undefined) {
    // Index -1 is the spoken "last tab", resolved against the
    // live count the parser cannot know.
    const hit = index === -1 ? tabs[tabs.length - 1] : tabs[index - 1];
    if (!hit) {
      await speak(
        `There is no tab ${index}. ${tabs.length} ` +
          `${tabs.length === 1 ? 'tab is' : 'tabs are'} open; ` +
          'say list open tabs to hear them.',
      );
      return undefined;
    }
    return hit;
  }
  if (name) {
    const match = matchTabByName(tabs.map((t) => t.info), name);
    if (match.kind === 'ambiguous') {
      await speak(formatAmbiguousTabs(name, match.tabs));
      return undefined;
    }
    if (match.kind === 'none') {
      await speak(
        `No open tab matches "${name}". Say list open tabs to hear ` +
          'what is open, or open file and the name to open it.',
      );
      return undefined;
    }
    return tabs[match.tab.number - 1];
  }
  return tabs.find((t) => t.info.isActive) ?? tabs[0];
}

async function focusTab(live: LiveTab, speak: SpeakFn): Promise<boolean> {
  if (!live.switchable || !live.uri) {
    await speak(
      `${live.info.label} is not a text tab, so I cannot switch to ` +
        'it by voice. It is still in the list, and close tab can ' +
        'close it.',
    );
    return false;
  }
  await vscode.window.showTextDocument(live.uri, {
    viewColumn: live.viewColumn,
    preview: false,
    preserveFocus: false,
  });
  return true;
}

/** "switch to tab auth" / "switch to tab 2" / "go to the auth tab" */
export async function switchTab(
  name: string | undefined,
  index: number | undefined,
  speak: SpeakFn,
): Promise<void> {
  const live = await resolveTab(name, index, speak);
  if (!live) {
    return;
  }
  const { tabs, groupCount } = collectTabs();
  if (live.info.isActive) {
    await speak(
      `Already on ${describeTabLanding(live.info, tabs.length, groupCount)}`,
    );
    return;
  }
  if (await focusTab(live, speak)) {
    await speak(describeTabLanding(live.info, tabs.length, groupCount));
  }
}

/** "next tab" / "previous tab" — wraps, skips unswitchable tabs. */
export async function stepTab(
  direction: 'next' | 'previous',
  speak: SpeakFn,
): Promise<void> {
  const { tabs, groupCount } = collectTabs();
  if (tabs.length === 0) {
    await speak('No tabs are open.');
    return;
  }
  if (tabs.length === 1) {
    await speak(
      `Only one tab is open: ${describeTabLanding(tabs[0].info, 1, groupCount)}`,
    );
    return;
  }
  // Walk from the neighbour until a switchable tab turns up, so a
  // notebook tab in the ring never traps next/previous on itself.
  let skipped = 0;
  let cursor = tabs.map((t) => t.info);
  let landing: LiveTab | undefined;
  for (let i = 0; i < tabs.length; i++) {
    const next = neighbourTab(cursor, direction);
    if (!next) {
      break;
    }
    const live = tabs[next.number - 1];
    if (live.switchable) {
      landing = live;
      break;
    }
    skipped += 1;
    cursor = cursor.map((info) => ({
      ...info,
      isActive: info.number === next.number,
    }));
  }
  if (!landing) {
    await speak(
      'None of the open tabs is a text tab I can switch to by voice.',
    );
    return;
  }
  if (await focusTab(landing, speak)) {
    const note =
      skipped > 0
        ? ` Skipped ${skipped} tab${skipped === 1 ? '' : 's'} I cannot switch to by voice.`
        : '';
    await speak(
      describeTabLanding(landing.info, tabs.length, groupCount) + note,
    );
  }
}

async function closeCleanTab(live: LiveTab, speak: SpeakFn): Promise<void> {
  const label = live.info.label;
  const closed = live.tab
    ? await vscode.window.tabGroups.close(live.tab)
    : false;
  if (!closed) {
    await speak(`${label} is still open; VS Code did not close it.`);
    return;
  }
  const { tabs } = collectTabs();
  const now = tabs.find((t) => t.info.isActive);
  await speak(
    `Closed ${label}. ` +
      (tabs.length === 0
        ? 'No tabs are open now.'
        : `${tabs.length} tab${tabs.length === 1 ? '' : 's'} left` +
          (now ? `, now on ${now.info.label}.` : '.')),
  );
}

/**
 * "close tab" / "close tab auth" / "close tab 2" — and the older
 * "close editor" / "बंद करो", which used to land in VS Code's
 * visual unsaved-changes dialog. Clean closes at once; unsaved
 * asks first and waits for the spoken yes.
 */
export async function closeTab(
  name: string | undefined,
  index: number | undefined,
  speak: SpeakFn,
): Promise<void> {
  const live = await resolveTab(name, index, speak);
  if (!live) {
    return;
  }
  if (!live.info.isDirty) {
    clearPendingCloseTab();
    await closeCleanTab(live, speak);
    return;
  }
  pending = {
    uriString: live.uri?.toString(),
    label: live.info.label,
    number: live.info.number,
    expiresAt: Date.now() + CLOSE_TAB_CONFIRM_MS,
  };
  setPendingConfirm('closeTab');
  const keep = live.info.isActive
    ? 'To keep the changes, say no, then save, then close again.'
    : 'To keep the changes, say no, switch to it, save, then close again.';
  await speak(
    `${live.info.label} has unsaved changes. Closing it now loses ` +
      `them. Say yes to close without saving, or no to keep it open. ${keep}`,
  );
}

/** The spoken yes: discard and close, re-checked against the live tab. */
export async function confirmCloseTab(speak: SpeakFn): Promise<void> {
  if (!pending) {
    await speak('Nothing is waiting to be closed.');
    return;
  }
  const proposal = pending;
  clearPendingCloseTab();
  if (Date.now() > proposal.expiresAt) {
    await speak(
      `That close proposal expired, so ${proposal.label} is still ` +
        'open. Say close tab again if you still want it closed.',
    );
    return;
  }
  const { tabs } = collectTabs();
  const live =
    tabs.find(
      (t) =>
        proposal.uriString !== undefined &&
        t.uri?.toString() === proposal.uriString,
    ) ?? tabs.find((t) => t.info.number === proposal.number && t.info.label === proposal.label);
  if (!live) {
    await speak(`${proposal.label} is already closed.`);
    return;
  }
  if (!live.info.isDirty) {
    // Saved (or reverted) while the question was waiting: there is
    // nothing left to lose, so this is just a clean close now.
    await closeCleanTab(live, speak);
    return;
  }
  if (live.switchable && live.uri) {
    // Focus first, then revert-and-close: discards the changes
    // without VS Code's visual dialog ever appearing.
    await vscode.window.showTextDocument(live.uri, {
      viewColumn: live.viewColumn,
      preview: false,
      preserveFocus: false,
    });
    await vscode.commands.executeCommand(
      'workbench.action.revertAndCloseActiveEditor',
    );
  } else if (live.tab) {
    // No revert-and-close for notebook/custom tabs: tabGroups.close
    // may show VS Code's own dialog, and its answer decides.
    const closed = await vscode.window.tabGroups.close(live.tab);
    if (!closed) {
      await speak(`${live.info.label} is still open.`);
      return;
    }
  }
  const after = collectTabs();
  const stillOpen = after.tabs.some(
    (t) =>
      proposal.uriString !== undefined &&
      t.uri?.toString() === proposal.uriString,
  );
  if (stillOpen) {
    await speak(`${live.info.label} is still open; nothing was discarded.`);
    return;
  }
  const now = after.tabs.find((t) => t.info.isActive);
  await speak(
    `Closed ${live.info.label} without saving. ` +
      (after.tabs.length === 0
        ? 'No tabs are open now.'
        : `${after.tabs.length} tab${after.tabs.length === 1 ? '' : 's'} left` +
          (now ? `, now on ${now.info.label}.` : '.')),
  );
}

/** The spoken no: the tab and its unsaved changes stay. */
export async function cancelCloseTab(speak: SpeakFn): Promise<void> {
  if (!pending) {
    await speak('Nothing is waiting to be closed.');
    return;
  }
  const label = pending.label;
  clearPendingCloseTab();
  await speak(`Kept ${label} open, unsaved changes and all.`);
}

/** "split editor" / "split editor right" / "split editor down" */
export async function splitEditor(
  direction: 'right' | 'down',
  speak: SpeakFn,
): Promise<void> {
  const { tabs } = collectTabs();
  if (tabs.length === 0) {
    await speak('No file is open to split. Open a file first.');
    return;
  }
  await vscode.commands.executeCommand(
    direction === 'down'
      ? 'workbench.action.splitEditorDown'
      : 'workbench.action.splitEditorRight',
  );
  const after = collectTabs();
  const active = after.tabs.find((t) => t.info.isActive);
  await speak(
    `Split the editor ${direction === 'down' ? 'down' : 'to the right'}. ` +
      `${after.groupCount} editor group${after.groupCount === 1 ? '' : 's'} now` +
      (active
        ? `, ${active.info.label} active in group ${active.info.group}. ` +
          'Say list open tabs, or focus the other editor group.'
        : '.'),
  );
}

/** "focus the other editor group" / "go to the other window" */
export async function focusOtherGroup(speak: SpeakFn): Promise<void> {
  const { groupCount } = collectTabs();
  if (groupCount < 2) {
    await speak(
      'There is only one editor group. Say split editor to make another.',
    );
    return;
  }
  await vscode.commands.executeCommand('workbench.action.focusNextGroup');
  const after = collectTabs();
  const active = after.tabs.find((t) => t.info.isActive);
  await speak(
    active
      ? `Group ${active.info.group} of ${after.groupCount}: ` +
          describeTabLanding(active.info, after.tabs.length, after.groupCount)
      : `Focused the next editor group, ${after.groupCount} in all.`,
  );
}
