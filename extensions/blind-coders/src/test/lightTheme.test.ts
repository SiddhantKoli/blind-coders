/**
 * Light mode tests — the bright high-contrast theme, large-text
 * option and sidebar sizing. Plain node:test, no VS Code host.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseVoiceCommand } from '../parser';
import { voiceSidebarHtml } from '../sidebarHtml';
import {
  BIG_CURSOR_STYLE,
  BIG_CURSOR_WIDTH,
  LARGE_TEXT_FONT_SIZE,
  LARGE_TEXT_LINE_HEIGHT,
} from '../displayPure';

const root = join(__dirname, '..', '..');
const theme = JSON.parse(
  readFileSync(
    join(root, 'themes', 'blind-coders-light-color-theme.json'),
    'utf8',
  ),
) as {
  name: string;
  type: string;
  colors: Record<string, string>;
  tokenColors: { settings: { foreground?: string } }[];
};
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  contributes: {
    themes: { label: string; uiTheme: string; path: string }[];
    configurationDefaults?: Record<string, string>;
    configuration: { properties: Record<string, { default?: unknown }> };
  };
};

function luminance(hex: string): number {
  const rgb = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('theme is contributed as a light theme', () => {
  assert.deepEqual(pkg.contributes.themes, [
    {
      label: 'Blind Coders Light',
      uiTheme: 'vs',
      path: './themes/blind-coders-light-color-theme.json',
    },
  ]);
  assert.equal(theme.name, 'Blind Coders Light');
  assert.equal(theme.type, 'light');
  // First launch is light, not plain dark VS Code.
  assert.equal(
    pkg.contributes.configurationDefaults?.['workbench.colorTheme'],
    'Blind Coders Light',
  );
});

test('entire UI is a white base: editor, sidebar, terminal, bars', () => {
  const whiteBase = [
    'editor.background',
    'sideBar.background',
    'activityBar.background',
    'panel.background',
    'terminal.background',
    'titleBar.activeBackground',
    'editorGroupHeader.tabsBackground',
    'tab.inactiveBackground',
    'input.background',
    'dropdown.background',
    'menu.background',
    'notifications.background',
    'quickInput.background',
  ];
  for (const key of whiteBase) {
    assert.equal(theme.colors[key], '#FFFFFF', key);
  }
});

test('accents are dominant strong colours, not washed pastel', () => {
  assert.equal(theme.colors['statusBar.background'], '#FFD700');
  assert.equal(theme.colors['tab.activeBackground'], '#FFD700');
  assert.equal(theme.colors['button.background'], '#0000CC');
  assert.equal(theme.colors['editor.selectionBackground'], '#FFD700');
  assert.equal(theme.colors['activityBar.activeBackground'], '#FFD700');
  assert.equal(theme.colors['badge.background'], '#B00020');
});

test('text pairs meet AAA contrast on their backgrounds', () => {
  const pairs: [string, string][] = [
    ['editor.foreground', 'editor.background'],
    ['sideBar.foreground', 'sideBar.background'],
    ['activityBar.foreground', 'activityBar.background'],
    ['terminal.foreground', 'terminal.background'],
    ['statusBar.foreground', 'statusBar.background'],
    ['button.foreground', 'button.background'],
    ['tab.activeForeground', 'tab.activeBackground'],
    ['list.activeSelectionForeground', 'list.activeSelectionBackground'],
    ['badge.foreground', 'badge.background'],
    ['input.foreground', 'input.background'],
    ['menu.foreground', 'menu.background'],
  ];
  for (const [fg, bg] of pairs) {
    assert.ok(
      contrast(theme.colors[fg], theme.colors[bg]) >= 7,
      `${fg} on ${bg}`,
    );
  }
  for (const token of theme.tokenColors) {
    if (token.settings.foreground && token.settings.foreground !== '#FFFFFF') {
      assert.ok(
        contrast(token.settings.foreground, '#FFFFFF') >= 4.5,
        token.settings.foreground,
      );
    }
  }
});

test('large text option: setting, sizes and voice phrases', () => {
  assert.equal(
    pkg.contributes.configuration.properties['blindCoders.largeText']
      .default,
    false,
  );
  assert.equal(LARGE_TEXT_FONT_SIZE, 22);
  assert.equal(LARGE_TEXT_LINE_HEIGHT, 1.6);
  assert.deepEqual(parseVoiceCommand('large text on'), {
    type: 'setLargeText',
    on: true,
  });
  assert.deepEqual(parseVoiceCommand('large text off'), {
    type: 'setLargeText',
    on: false,
  });
  assert.deepEqual(parseVoiceCommand('बड़ा टेक्स्ट चालू करो'), {
    type: 'setLargeText',
    on: true,
  });
  assert.deepEqual(parseVoiceCommand('bada text band karo'), {
    type: 'setLargeText',
    on: false,
  });
  // Neighbours untouched.
  assert.deepEqual(parseVoiceCommand('light mode'), {
    type: 'setTheme',
    theme: 'light',
  });
  assert.deepEqual(parseVoiceCommand('make the text bigger'), {
    type: 'fontSizeBigger',
  });
});

test('sidebar has large-text sizing and strong status styling', () => {
  const html = voiceSidebarHtml();
  assert.match(html, /body\.large-text \{ font-size: 20px/);
  assert.match(html, /body\.large-text button \{[^}]*min-height: 48px/);
  assert.match(html, /classList\.toggle\('large-text', !!state\.largeText\)/);
  assert.match(
    html,
    /\.status\[data-status="listening"\][^}]*background: var\(--vscode-button-background\)/,
  );
});

test('big cursor: purple editor block, cyan terminal, AAA on white', () => {
  assert.equal(theme.colors['editorCursor.foreground'], '#7B00C9');
  assert.equal(theme.colors['editorCursor.background'], '#FFFFFF');
  assert.equal(theme.colors['terminalCursor.foreground'], '#006B7A');
  assert.equal(theme.colors['terminalCursor.background'], '#FFFFFF');
  assert.ok(contrast('#7B00C9', '#FFFFFF') >= 7, 'purple cursor AAA');
  assert.ok(contrast('#006B7A', '#FFFFFF') >= 4.5, 'cyan cursor AA+');
  assert.equal(BIG_CURSOR_STYLE, 'block');
  assert.equal(BIG_CURSOR_WIDTH, 4);
});

test('sidebar buttons: each a different dominant colour, AAA text', () => {
  const html = voiceSidebarHtml();
  const buttons: [string, string, string][] = [
    ['btn-listen', '#0000CC', '#FFFFFF'],
    ['btn-translate', '#006400', '#FFFFFF'],
    ['btn-clone', '#6A0DAD', '#FFFFFF'],
    ['btn-where', '#FFD700', '#000000'],
  ];
  const seen = new Set<string>();
  for (const [id, bg, fg] of buttons) {
    assert.match(
      html,
      new RegExp(`#${id} \\{ background: ${bg}; color: ${fg}; \\}`),
      id,
    );
    assert.ok(contrast(fg, bg) >= 7, `${id} AAA`);
    seen.add(bg);
  }
  assert.equal(seen.size, buttons.length, 'all colours different');
  // Pressed listen/translate = red stop, also AAA.
  assert.match(html, /aria-pressed="true"\][^{]*\{ background: #B00020; color: #FFFFFF; \}/);
  assert.ok(contrast('#FFFFFF', '#B00020') >= 7, 'pressed red AAA');
});

test('sidebar mouse pointer is a big purple arrow with fallback', () => {
  const html = voiceSidebarHtml();
  assert.match(html, /cursor: url\("data:image\/svg\+xml,[^"]*%237B00C9[^"]*"\) 8 4, auto/);
  assert.match(html, /cursor: url\("data:image\/svg\+xml,[^"]*"\) 8 4, pointer/);
  assert.match(html, /img-src data:/);
});
