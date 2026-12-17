/**
 * Number/unit converter — VS Code wiring for convertPure.ts.
 *
 * "What is this number in hex" reads the selection when it is a
 * number, else the literal at (or nearest to) the cursor on the
 * current line, and says when it had to take the nearest one.
 * Spoken conversions ("convert 255 to hex", "convert 90 minutes
 * to hours") need no editor at all. "How many bytes is this"
 * takes the number at the cursor as a byte count, or, when text
 * is selected that is not a number, the UTF-8 byte length of the
 * selection. Timestamps speak UTC and the local zone. Asked in
 * Hindi, answers are spoken in Hindi. Nothing here edits
 * anything or touches the clipboard.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import { parseConvertPhrase } from './convertPhrase';
import {
  formatAllBases,
  formatBaseConversion,
  formatByteSize,
  formatConvertNoEditor,
  formatNoNumberOnLine,
  formatTimestamp,
  formatUnitConversion,
  numberNearOffset,
  parseBaseWord,
  parseNumberLiteral,
  parseSpokenAmount,
  parseUnitWord,
} from './convertPure';
import type {
  ConvertLanguage,
  NumberBase,
  ParsedNumberLiteral,
} from './convertPure';

interface CursorNumber {
  literal: ParsedNumberLiteral;
  nearest: boolean;
}

/**
 * The number the user means: the selection if it is exactly a
 * number, else the literal at or nearest the cursor on the line.
 */
function numberAtCursor(): CursorNumber | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const selection = editor.selection;
  if (!selection.isEmpty) {
    const selected = editor.document.getText(selection).trim();
    const exact = parseNumberLiteral(selected);
    if (exact) {
      return { literal: exact, nearest: false };
    }
  }
  const line = editor.document.lineAt(selection.active.line).text;
  const found = numberNearOffset(line, selection.active.character);
  return found
    ? { literal: found.literal, nearest: !found.atCursor }
    : undefined;
}

export async function describeNumberAtCursor(
  speak: SpeakFn,
  language: ConvertLanguage = 'en',
  to?: NumberBase,
): Promise<void> {
  if (!vscode.window.activeTextEditor) {
    await speak(formatConvertNoEditor(language));
    return;
  }
  const found = numberAtCursor();
  if (!found) {
    await speak(formatNoNumberOnLine(language));
    return;
  }
  await speak(
    to
      ? formatBaseConversion(found.literal, to, language, found.nearest)
      : formatAllBases(found.literal, language, found.nearest),
  );
}

/**
 * One spoken conversion. The phrase layer has already checked
 * the target is a known base or unit; here the amount and the
 * source are resolved, and anything unusable is refused by name
 * rather than guessed.
 */
export async function convertSpokenValue(
  value: string,
  from: string | undefined,
  to: string,
  speak: SpeakFn,
  language: ConvertLanguage = 'en',
): Promise<void> {
  const toBase = parseBaseWord(to);
  const toUnit = parseUnitWord(to);
  const fromBase = from ? parseBaseWord(from) : undefined;
  const fromUnit = from ? parseUnitWord(from) : undefined;
  const amount = parseSpokenAmount(value, fromBase);
  if (!amount) {
    await speak(
      language === 'hi'
        ? `मुझे "${value}" संख्या नहीं समझ आई। कहिए convert 255 to hex, या convert 90 minutes to hours।`
        : `I could not read "${value}" as a number. Try convert 255 to hex, or convert 90 minutes to hours.`,
    );
    return;
  }
  if (toBase) {
    if (fromUnit) {
      await speak(
        language === 'hi'
          ? `${fromUnit.hi} को संख्या के आधार में नहीं बदल सकता।`
          : `I cannot convert ${fromUnit.en} into a number base.`,
      );
      return;
    }
    if (amount.integer === undefined) {
      await speak(
        language === 'hi'
          ? `${value} एक भिन्न संख्या है, इसलिए इसे आधार में नहीं बदल सकता। सिर्फ़ पूर्णांक बदलता हूँ।`
          : `${value} is a fraction, so it has no exact form in another base here. I convert whole numbers only.`,
      );
      return;
    }
    const literal: ParsedNumberLiteral = {
      text: value,
      base: fromBase ?? 'decimal',
      integer: amount.integer,
      value: amount.value,
      isFraction: false,
    };
    await speak(formatBaseConversion(literal, toBase, language));
    return;
  }
  if (toUnit) {
    if (fromBase) {
      await speak(
        language === 'hi'
          ? `संख्या के आधार को ${toUnit.hi} में नहीं बदल सकता।`
          : `I cannot convert a number base into ${toUnit.en}.`,
      );
      return;
    }
    if (!fromUnit) {
      // "convert 1024 to kilobytes": bytes is the only sane
      // source, and the answer says so. A time target without a
      // source is genuinely ambiguous, so it is refused.
      if (toUnit.kind !== 'bytes') {
        await speak(
          language === 'hi'
            ? `${value} किसमें है? कहिए convert ${value} minutes to ${to}, ताकि अंदाज़ा न लगाना पड़े।`
            : `${value} in what? Say convert ${value} minutes to ${to}, so I do not have to guess.`,
        );
        return;
      }
      const bytes = parseUnitWord('bytes')!;
      const spoken = formatUnitConversion(amount, bytes, toUnit, language);
      await speak(
        language === 'hi'
          ? `${value} को बाइट मानकर: ${spoken}`
          : `Taking ${value} as bytes: ${spoken}`,
      );
      return;
    }
    await speak(formatUnitConversion(amount, fromUnit, toUnit, language));
    return;
  }
  await speak(
    language === 'hi'
      ? `मुझे "${to}" में बदलना नहीं आता। हेक्स, बाइनरी, किलोबाइट या घंटे कहिए।`
      : `I do not know how to convert to "${to}". Try hex, binary, kilobytes, or hours.`,
  );
}

/** Palette input box: "255 to hex" or the full spoken phrase. */
export async function convertTypedValue(
  text: string,
  speak: SpeakFn,
): Promise<void> {
  const cleaned = text.trim().toLowerCase();
  const intent =
    parseConvertPhrase(cleaned, cleaned) ??
    parseConvertPhrase(`convert ${cleaned}`, cleaned);
  if (intent?.type === 'convertValue') {
    await convertSpokenValue(
      intent.value,
      intent.from,
      intent.to,
      speak,
      intent.language ?? 'en',
    );
    return;
  }
  await speak(
    'Type a conversion like 255 to hex, ff hex to decimal, or 90 minutes to hours.',
  );
}

export async function howManyBytesIsThis(
  speak: SpeakFn,
  language: ConvertLanguage = 'en',
  to?: string,
): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    await speak(formatConvertNoEditor(language));
    return;
  }
  const selection = editor.selection;
  let bytes: number | undefined;
  let what: string | undefined;
  if (!selection.isEmpty) {
    const selected = editor.document.getText(selection);
    const exact = parseNumberLiteral(selected.trim());
    if (exact && !exact.isFraction) {
      bytes = exact.value;
    } else if (selected.length > 0) {
      // Selected text that is not a number: its UTF-8 length is
      // the honest answer to "how many bytes is this".
      bytes = Buffer.byteLength(selected, 'utf8');
      what =
        language === 'hi'
          ? 'चुना हुआ टेक्स्ट'
          : 'The selected text';
    }
  }
  if (bytes === undefined) {
    const found = numberAtCursor();
    if (!found) {
      await speak(formatNoNumberOnLine(language));
      return;
    }
    if (found.literal.isFraction) {
      await speak(
        language === 'hi'
          ? `${found.literal.text} भिन्न है, बाइट की गिनती पूर्णांक होती है।`
          : `${found.literal.text} is a fraction; a byte count is a whole number.`,
      );
      return;
    }
    bytes = found.literal.value;
    if (found.nearest) {
      what =
        language === 'hi'
          ? 'इस लाइन पर सबसे करीब संख्या'
          : 'The nearest number on this line';
    }
  }
  const toUnit = to ? parseUnitWord(to) : undefined;
  if (toUnit && toUnit.id !== 'byte') {
    const amount = { value: bytes, isFraction: false, text: String(bytes) };
    await speak(
      formatUnitConversion(
        amount,
        parseUnitWord('bytes')!,
        toUnit,
        language,
      ),
    );
    return;
  }
  await speak(formatByteSize(bytes, language, what));
}

export async function describeTimestampAtCursor(
  speak: SpeakFn,
  language: ConvertLanguage = 'en',
  value?: string,
): Promise<void> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (value !== undefined) {
    const literal = parseNumberLiteral(value.replace(/_/g, ''));
    if (!literal || literal.integer === undefined) {
      await speak(
        language === 'hi'
          ? `"${value}" टाइमस्टैम्प नहीं पढ़ सका।`
          : `I could not read "${value}" as a timestamp.`,
      );
      return;
    }
    await speak(
      formatTimestamp(literal.integer, language, { timeZone }),
    );
    return;
  }
  if (!vscode.window.activeTextEditor) {
    await speak(formatConvertNoEditor(language));
    return;
  }
  const found = numberAtCursor();
  if (!found) {
    await speak(formatNoNumberOnLine(language));
    return;
  }
  if (found.literal.integer === undefined) {
    await speak(
      language === 'hi'
        ? `${found.literal.text} भिन्न है, टाइमस्टैम्प पूर्णांक होता है।`
        : `${found.literal.text} is a fraction; a timestamp is a whole number.`,
    );
    return;
  }
  await speak(
    formatTimestamp(
      found.literal.integer,
      language,
      { timeZone },
      found.nearest,
    ),
  );
}
