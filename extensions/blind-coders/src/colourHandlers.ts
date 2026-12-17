/**
 * Colour reader — VS Code wiring for colourPure.ts.
 *
 * "What colour is this" reads the selection when there is one,
 * else the colour at (or nearest to) the cursor on the current
 * line, and speaks its nearest named colour, hex, lightness and
 * channels. Contrast asks speak the WCAG ratio with AA/AAA
 * verdicts for normal and large text; "list colours in this file"
 * groups duplicates with counts, capped. Asked in Hindi, answers
 * are spoken in Hindi. Nothing here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  colourNearOffset,
  findColoursInText,
  formatColourDescription,
  formatColourList,
  formatColourNoEditor,
  formatContrast,
  formatNoColourOnLine,
  nearestNamedColour,
  parseColourLiteral,
  parseSpokenColour,
} from './colourPure';
import type { ColourLanguage, ParsedColour } from './colourPure';

/**
 * The colour the user means: the selection if it holds one, else
 * the colour at or nearest the cursor on the current line.
 */
function colourAtCursor(): ParsedColour | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const selection = editor.selection;
  if (!selection.isEmpty) {
    const selected = editor.document.getText(selection);
    const exact = parseColourLiteral(
      selected.trim().replace(/^['"`]|['"`]$/g, ''),
    );
    if (exact) {
      return exact;
    }
    const inSelection = findColoursInText(selected);
    if (inSelection.length > 0) {
      return inSelection[0];
    }
  }
  const line = editor.document.lineAt(selection.active.line).text;
  return colourNearOffset(line, selection.active.character);
}

async function withColour(
  speak: SpeakFn,
  language: ColourLanguage,
  use: (colour: ParsedColour) => string,
): Promise<void> {
  if (!vscode.window.activeTextEditor) {
    await speak(formatColourNoEditor(language));
    return;
  }
  const colour = colourAtCursor();
  if (!colour) {
    await speak(formatNoColourOnLine(language));
    return;
  }
  await speak(use(colour));
}

export async function describeColourAtCursor(
  speak: SpeakFn,
  language: ColourLanguage = 'en',
): Promise<void> {
  await withColour(speak, language, (colour) =>
    formatColourDescription(colour, language),
  );
}

export async function contrastWithWhiteOrBlack(
  against: 'white' | 'black',
  speak: SpeakFn,
  language: ColourLanguage = 'en',
): Promise<void> {
  await withColour(speak, language, (colour) => {
    const background = parseColourLiteral(against)!;
    const nearest = nearestNamedColour(colour);
    return formatContrast(
      {
        colour,
        label:
          colour.kind === 'flutterNamed' ? colour.text : nearest.name,
        labelHi: 'यह रंग',
      },
      {
        colour: background,
        label: against,
        labelHi: against === 'white' ? 'सफेद' : 'काला',
      },
      language,
    );
  });
}

export async function contrastBetween(
  first: string,
  second: string,
  speak: SpeakFn,
  language: ColourLanguage = 'en',
): Promise<void> {
  const firstColour = parseSpokenColour(first);
  const secondColour = parseSpokenColour(second);
  const unknown = !firstColour ? first : !secondColour ? second : undefined;
  if (unknown !== undefined || !firstColour || !secondColour) {
    await speak(
      language === 'hi'
        ? `मुझे "${unknown}" रंग नहीं पता। कोई नाम वाला रंग कहिए, जैसे लाल या dark blue, या hex, जैसे hash FF0000।`
        : `I don't know the colour "${unknown}". Try a named colour like red or dark blue, or hex like hash FF0000.`,
    );
    return;
  }
  await speak(
    formatContrast(
      {
        colour: firstColour.colour,
        label: firstColour.label,
        labelHi: firstColour.labelHi,
      },
      {
        colour: secondColour.colour,
        label: secondColour.label,
        labelHi: secondColour.labelHi,
      },
      language,
    ),
  );
}

export async function listColoursInFile(
  speak: SpeakFn,
  language: ColourLanguage = 'en',
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatColourNoEditor(language));
    return;
  }
  const fileName =
    editor.document.fileName.split(/[\\/]/).pop() ?? editor.document.fileName;
  await speak(
    formatColourList(editor.document.getText(), fileName, language),
  );
}
