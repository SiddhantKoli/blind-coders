/**
 * Tabs / editor windows pure helpers + parser phrases.
 * Plain node:test, no VS Code host. Run with: npm run test:unit
 * (after `npm run compile`).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeTabLanding,
  formatAmbiguousTabs,
  formatTabList,
  matchTabByName,
  neighbourTab,
} from '../tabVoicePure';
import type { TabInfo } from '../tabVoicePure';
import { parseVoiceCommand } from '../parser';
import {
  clearAllPendingConfirms,
  setPendingConfirm,
} from '../pendingConfirm';

function tab(partial: Partial<TabInfo> & { number: number }): TabInfo {
  return {
    group: 1,
    label: `file${partial.number}.js`,
    isActive: false,
    isDirty: false,
    isPinned: false,
    isPreview: false,
    ...partial,
  };
}

const TABS: TabInfo[] = [
  tab({ number: 1, label: 'auth.js', pathLabel: 'src/auth.js', isActive: true }),
  tab({ number: 2, label: 'index.ts', pathLabel: 'src/index.ts', isDirty: true }),
  tab({ number: 3, label: 'README.md', pathLabel: 'README.md', group: 2 }),
];

test('formatTabList numbers tabs and flags active/unsaved/group', () => {
  const spoken = formatTabList(TABS, 2);
  assert.match(spoken, /^3 tabs open in 2 editor groups\./);
  assert.match(spoken, /Tab 1: auth\.js, group 1, active/);
  assert.match(spoken, /Tab 2: index\.ts, group 1, unsaved changes/);
  assert.match(spoken, /Tab 3: README\.md, group 2/);
  assert.match(spoken, /switch to tab/);
});

test('formatTabList: empty, single, duplicate labels, cap', () => {
  assert.match(formatTabList([], 0), /No tabs are open/);
  assert.match(formatTabList([TABS[0]], 1), /^1 tab open\. Tab 1: auth\.js, active/);
  const dupes = [
    tab({ number: 1, label: 'index.ts', pathLabel: 'src/index.ts' }),
    tab({ number: 2, label: 'index.ts', pathLabel: 'test/index.ts' }),
  ];
  const spoken = formatTabList(dupes, 1);
  assert.match(spoken, /Tab 1: src\/index\.ts/);
  assert.match(spoken, /Tab 2: test\/index\.ts/);
  const many = Array.from({ length: 13 }, (_, i) => tab({ number: i + 1 }));
  assert.match(formatTabList(many, 1), /And 3 more, tabs 11 to 13/);
});

test('matchTabByName: exact, stem, spoken extension, path, substring', () => {
  assert.deepEqual(matchTabByName(TABS, 'auth.js'), { kind: 'one', tab: TABS[0] });
  assert.deepEqual(matchTabByName(TABS, 'auth'), { kind: 'one', tab: TABS[0] });
  assert.deepEqual(matchTabByName(TABS, 'auth dot js'), { kind: 'one', tab: TABS[0] });
  assert.deepEqual(matchTabByName(TABS, 'read me'), { kind: 'one', tab: TABS[2] });
  assert.deepEqual(matchTabByName(TABS, 'src auth'), { kind: 'one', tab: TABS[0] });
  assert.deepEqual(matchTabByName(TABS, 'nope'), { kind: 'none' });
  assert.deepEqual(matchTabByName(TABS, '  '), { kind: 'none' });
});

test('matchTabByName: duplicates are ambiguous, path disambiguates', () => {
  const dupes = [
    tab({ number: 1, label: 'index.ts', pathLabel: 'src/index.ts' }),
    tab({ number: 2, label: 'index.ts', pathLabel: 'test/index.ts' }),
  ];
  const ambiguous = matchTabByName(dupes, 'index');
  assert.equal(ambiguous.kind, 'ambiguous');
  if (ambiguous.kind === 'ambiguous') {
    assert.equal(ambiguous.tabs.length, 2);
    assert.match(
      formatAmbiguousTabs('index', ambiguous.tabs),
      /tab 1, src\/index\.ts; tab 2, test\/index\.ts/,
    );
  }
  assert.deepEqual(matchTabByName(dupes, 'test index'), {
    kind: 'one',
    tab: dupes[1],
  });
});

test('neighbourTab wraps and starts from an end with no active tab', () => {
  assert.equal(neighbourTab(TABS, 'next')?.number, 2);
  assert.equal(neighbourTab(TABS, 'previous')?.number, 3);
  const noneActive = TABS.map((t) => ({ ...t, isActive: false }));
  assert.equal(neighbourTab(noneActive, 'next')?.number, 1);
  assert.equal(neighbourTab(noneActive, 'previous')?.number, 3);
  assert.equal(neighbourTab([], 'next'), undefined);
});

test('describeTabLanding reads name, position, group, dirty', () => {
  assert.equal(
    describeTabLanding(TABS[1], 3, 2),
    'index.ts, tab 2 of 3, group 1, unsaved changes.',
  );
  assert.equal(describeTabLanding(TABS[0], 3, 1), 'auth.js, tab 1 of 3.');
});

test('parser: list open tabs/files', () => {
  for (const phrase of [
    'list open tabs', 'list tabs', 'what tabs are open',
    'how many tabs are open', 'list open files', 'what files are open',
    'which files are open', 'open files',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), { type: 'listOpenTabs' }, phrase);
  }
  // The explorer list is a different command and stays one.
  assert.deepEqual(parseVoiceCommand('list files'), { type: 'listFiles' });
});

test('parser: switch tab by name, number, ordinal, last', () => {
  assert.deepEqual(parseVoiceCommand('switch to tab auth'), {
    type: 'switchTab', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('switch to the auth tab'), {
    type: 'switchTab', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('switch to tab 2'), {
    type: 'switchTab', index: 2,
  });
  assert.deepEqual(parseVoiceCommand('go to tab two'), {
    type: 'switchTab', index: 2,
  });
  assert.deepEqual(parseVoiceCommand('switch to second tab'), {
    type: 'switchTab', index: 2,
  });
  assert.deepEqual(parseVoiceCommand('go to the last tab'), {
    type: 'switchTab', index: -1,
  });
  assert.deepEqual(parseVoiceCommand('next tab'), { type: 'nextTab' });
  assert.deepEqual(parseVoiceCommand('previous tab'), { type: 'prevTab' });
  // Bare switch-to is still a branch checkout, never a tab.
  assert.deepEqual(parseVoiceCommand('switch to feature-x'), {
    type: 'gitCheckout', branch: 'feature-x',
  });
});

test('parser: close tab forms and confirm/cancel', () => {
  assert.deepEqual(parseVoiceCommand('close tab'), { type: 'closeTab' });
  assert.deepEqual(parseVoiceCommand('close this tab'), { type: 'closeTab' });
  assert.deepEqual(parseVoiceCommand('close tab auth'), {
    type: 'closeTab', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('close the auth tab'), {
    type: 'closeTab', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('close tab 3'), {
    type: 'closeTab', index: 3,
  });
  assert.deepEqual(parseVoiceCommand('confirm close tab'), {
    type: 'confirmCloseTab',
  });
  assert.deepEqual(parseVoiceCommand('close without saving'), {
    type: 'confirmCloseTab',
  });
  assert.deepEqual(parseVoiceCommand('cancel close tab'), {
    type: 'cancelCloseTab',
  });
  // The older close phrases keep their intent (handler now guards).
  assert.deepEqual(parseVoiceCommand('close editor'), { type: 'closeEditor' });
  assert.deepEqual(parseVoiceCommand('close file'), { type: 'closeEditor' });
});

test('parser: split and focus other group', () => {
  assert.deepEqual(parseVoiceCommand('split editor'), {
    type: 'splitEditor', direction: 'right',
  });
  assert.deepEqual(parseVoiceCommand('split editor right'), {
    type: 'splitEditor', direction: 'right',
  });
  assert.deepEqual(parseVoiceCommand('split editor down'), {
    type: 'splitEditor', direction: 'down',
  });
  assert.deepEqual(parseVoiceCommand('split screen'), {
    type: 'splitEditor', direction: 'right',
  });
  assert.deepEqual(parseVoiceCommand('focus the other editor group'), {
    type: 'focusOtherGroup',
  });
  assert.deepEqual(parseVoiceCommand('go to the other window'), {
    type: 'focusOtherGroup',
  });
});

test('parser: Hindi tabs, Devanagari and Roman', () => {
  assert.deepEqual(parseVoiceCommand('खुली फ़ाइलें दिखाओ'), { type: 'listOpenTabs' });
  assert.deepEqual(parseVoiceCommand('कितने टैब खुले हैं'), { type: 'listOpenTabs' });
  assert.deepEqual(parseVoiceCommand('khuli files dikhao'), { type: 'listOpenTabs' });
  assert.deepEqual(parseVoiceCommand('अगला टैब'), { type: 'nextTab' });
  assert.deepEqual(parseVoiceCommand('pichla tab'), { type: 'prevTab' });
  assert.deepEqual(parseVoiceCommand('टैब 2 पर जाओ'), {
    type: 'switchTab', index: 2,
  });
  assert.deepEqual(parseVoiceCommand('टैब दो पर जाओ'), {
    type: 'switchTab', index: 2,
  });
  assert.deepEqual(parseVoiceCommand('auth टैब पर जाओ'), {
    type: 'switchTab', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('tab do par jao'), {
    type: 'switchTab', index: 2,
  });
  assert.deepEqual(parseVoiceCommand('टैब auth बंद करो'), {
    type: 'closeTab', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('auth tab band karo'), {
    type: 'closeTab', name: 'auth',
  });
  assert.deepEqual(parseVoiceCommand('टैब बंद करो'), { type: 'closeTab' });
  assert.deepEqual(parseVoiceCommand('tab band karo'), { type: 'closeTab' });
  assert.deepEqual(parseVoiceCommand('एडिटर बांटो'), {
    type: 'splitEditor', direction: 'right',
  });
  assert.deepEqual(parseVoiceCommand('editor neeche baanto'), {
    type: 'splitEditor', direction: 'down',
  });
  assert.deepEqual(parseVoiceCommand('दूसरी विंडो पर जाओ'), {
    type: 'focusOtherGroup',
  });
  assert.deepEqual(parseVoiceCommand('dusre editor par jao'), {
    type: 'focusOtherGroup',
  });
  // A negated close is refused, never performed.
  assert.equal(
    parseVoiceCommand('auth tab mat band karo').type,
    'unknown',
  );
});

test('parser: bare yes/no answer a pending unsaved close', () => {
  clearAllPendingConfirms();
  setPendingConfirm('closeTab');
  try {
    assert.deepEqual(parseVoiceCommand('yes'), { type: 'confirmCloseTab' });
    assert.deepEqual(parseVoiceCommand('yes close it'), {
      type: 'confirmCloseTab',
    });
    assert.deepEqual(parseVoiceCommand('हाँ टैब बंद करो'), {
      type: 'confirmCloseTab',
    });
    assert.deepEqual(parseVoiceCommand('no'), { type: 'cancelCloseTab' });
    assert.deepEqual(parseVoiceCommand('tab band mat karo'), {
      type: 'cancelCloseTab',
    });
    assert.deepEqual(parseVoiceCommand('keep it open'), {
      type: 'cancelCloseTab',
    });
  } finally {
    clearAllPendingConfirms();
  }
});
