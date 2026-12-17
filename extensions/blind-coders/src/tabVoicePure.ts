/**
 * Tabs / editor windows by voice — pure helpers (loop 8, FEATURE Q).
 *
 * No 'vscode' import: tabVoiceHandlers.ts turns the real tab groups
 * into TabInfo rows, and everything spoken or matched is decided
 * here so it is unit-testable with plain node
 * (src/test/tabVoice.test.ts).
 *
 * Tabs are numbered globally, in group order then tab order, the
 * same numbering the spoken list uses — "switch to tab 3" and
 * "close tab 3" mean the third tab of that list even when it lives
 * in the second split. A name is matched against the tab label and
 * its workspace-relative path, so two open files with the same name
 * in different folders can still be told apart by saying the folder
 * ("switch to tab src auth"), and a genuinely ambiguous name is
 * reported with the candidates instead of guessed at.
 */

import { normalizeFileQuery } from './fileExplorer';

/** One open tab, flattened out of its editor group. */
export interface TabInfo {
  /** 1-based number across all groups, as spoken in the list. */
  number: number;
  /** 1-based editor group (split) the tab lives in. */
  group: number;
  /** Text on the tab, e.g. "auth.js" or "Untitled-1". */
  label: string;
  /** Workspace-relative path when the tab is a file, else undefined. */
  pathLabel?: string;
  /** The selected tab of the focused group. */
  isActive: boolean;
  /** Unsaved changes (the dirty dot). */
  isDirty: boolean;
  isPinned: boolean;
  isPreview: boolean;
}

/** Tabs read out in one list before the rest are only counted. */
export const TAB_LIST_SPOKEN_LIMIT = 10;

function tabFlags(tab: TabInfo, groupCount: number): string {
  const flags: string[] = [];
  if (groupCount > 1) {
    flags.push(`group ${tab.group}`);
  }
  if (tab.isActive) {
    flags.push('active');
  }
  if (tab.isDirty) {
    flags.push('unsaved changes');
  }
  if (tab.isPinned) {
    flags.push('pinned');
  }
  if (tab.isPreview) {
    flags.push('preview');
  }
  return flags.length ? `, ${flags.join(', ')}` : '';
}

/**
 * The spoken open-tabs list. Duplicate labels get their folder path
 * spoken so the user can tell them apart (and say it back to switch
 * or close); unique labels stay short. Long lists are capped and
 * the remainder counted, never silently dropped.
 */
export function formatTabList(tabs: TabInfo[], groupCount: number): string {
  if (tabs.length === 0) {
    return 'No tabs are open. Say open file and a name to open one.';
  }
  const labelCounts = new Map<string, number>();
  for (const tab of tabs) {
    const key = tab.label.toLowerCase();
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
  }
  const spoken = tabs.slice(0, TAB_LIST_SPOKEN_LIMIT).map((tab) => {
    const duplicated = (labelCounts.get(tab.label.toLowerCase()) ?? 0) > 1;
    const name =
      duplicated && tab.pathLabel ? tab.pathLabel : tab.label;
    return `Tab ${tab.number}: ${name}${tabFlags(tab, groupCount)}`;
  });
  const groups =
    groupCount > 1 ? ` in ${groupCount} editor groups` : '';
  const head =
    tabs.length === 1
      ? `1 tab open${groups}. `
      : `${tabs.length} tabs open${groups}. `;
  const rest =
    tabs.length > TAB_LIST_SPOKEN_LIMIT
      ? ` And ${tabs.length - TAB_LIST_SPOKEN_LIMIT} more, ` +
        `tabs ${TAB_LIST_SPOKEN_LIMIT + 1} to ${tabs.length}.`
      : '';
  return (
    head +
    spoken.join('. ') +
    '.' +
    rest +
    ' Say switch to tab and a number or name, or close tab and a number.'
  );
}

/** Compact comparison form: lower case, no spaces or separators. */
function compact(text: string): string {
  return text.toLowerCase().replace(/[\s\-_/.]+/g, '');
}

function stem(label: string): string {
  const dot = label.lastIndexOf('.');
  return dot > 0 ? label.slice(0, dot) : label;
}

export type TabMatch =
  | { kind: 'one'; tab: TabInfo }
  | { kind: 'ambiguous'; tabs: TabInfo[] }
  | { kind: 'none' };

/**
 * Resolve a spoken tab name. Tiers, best first: exact label, exact
 * label without extension ("auth" for auth.js), exact relative
 * path, then a compact substring of the label or path ("read me"
 * finds README.md). The first tier with hits decides; more than
 * one hit there is ambiguous, never a coin flip.
 */
export function matchTabByName(tabs: TabInfo[], rawName: string): TabMatch {
  const query = normalizeFileQuery(rawName);
  if (!query) {
    return { kind: 'none' };
  }
  const queryCompact = compact(query);
  const tiers: Array<(tab: TabInfo) => boolean> = [
    (tab) => tab.label.toLowerCase() === query,
    (tab) => stem(tab.label).toLowerCase() === query,
    (tab) =>
      tab.pathLabel !== undefined &&
      tab.pathLabel.toLowerCase() === query,
    (tab) =>
      tab.pathLabel !== undefined &&
      compact(tab.pathLabel) === queryCompact,
    (tab) => compact(tab.label).includes(queryCompact),
    (tab) =>
      tab.pathLabel !== undefined &&
      compact(tab.pathLabel).includes(queryCompact),
  ];
  for (const tier of tiers) {
    const hits = tabs.filter(tier);
    if (hits.length === 1) {
      return { kind: 'one', tab: hits[0] };
    }
    if (hits.length > 1) {
      return { kind: 'ambiguous', tabs: hits };
    }
  }
  return { kind: 'none' };
}

/** Spoken refusal for an ambiguous name, with the way to disambiguate. */
export function formatAmbiguousTabs(name: string, tabs: TabInfo[]): string {
  const candidates = tabs
    .map((tab) => `tab ${tab.number}, ${tab.pathLabel ?? tab.label}`)
    .join('; ');
  return (
    `More than one open tab matches "${name}": ${candidates}. ` +
    'Say switch to tab and the number.'
  );
}

/**
 * The tab a next/previous step lands on, wrapping at both ends.
 * With no active tab (focus is in the terminal or sidebar) next
 * starts at the first tab and previous at the last, rather than
 * doing nothing.
 */
export function neighbourTab(
  tabs: TabInfo[],
  direction: 'next' | 'previous',
): TabInfo | undefined {
  if (tabs.length === 0) {
    return undefined;
  }
  const active = tabs.findIndex((tab) => tab.isActive);
  if (active < 0) {
    return direction === 'next' ? tabs[0] : tabs[tabs.length - 1];
  }
  const step = direction === 'next' ? 1 : -1;
  return tabs[(active + step + tabs.length) % tabs.length];
}

/** "auth.js, tab 2 of 5" / with group when split. Landing readback. */
export function describeTabLanding(
  tab: TabInfo,
  total: number,
  groupCount: number,
): string {
  const group = groupCount > 1 ? `, group ${tab.group}` : '';
  const dirty = tab.isDirty ? ', unsaved changes' : '';
  return `${tab.label}, tab ${tab.number} of ${total}${group}${dirty}.`;
}
