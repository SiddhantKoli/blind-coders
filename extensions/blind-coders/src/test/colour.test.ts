/**
 * Colour reader tests — pure parsing of every literal form,
 * nearest-name and lightness, WCAG contrast on known pairs,
 * file collection/grouping/cap, spoken-colour resolution, phrase
 * parsing (English colour+color, Hindi, Hinglish), negations and
 * neighbour non-hijack. Plain node:test; the editor wiring is
 * covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectColours,
  colourNearOffset,
  contrastRatio,
  findColoursInText,
  formatColourDescription,
  formatColourList,
  formatContrast,
  lightnessWord,
  nearestNamedColour,
  parseColourLiteral,
  parseSpokenColour,
  wcagVerdict,
} from '../colourPure';
import { parseVoiceCommand } from '../parser';

test('hex parsing: 3, 4, 6 and 8 digits, alpha only when written', () => {
  assert.deepEqual(parseColourLiteral('#f00'), {
    r: 255, g: 0, b: 0, a: undefined, kind: 'hex', text: '#f00', hasAlpha: false,
  });
  const shortAlpha = parseColourLiteral('#f008')!;
  assert.equal(shortAlpha.r, 255);
  assert.ok(Math.abs(shortAlpha.a! - 0x88 / 255) < 1e-9);
  assert.equal(shortAlpha.hasAlpha, true);
  const long = parseColourLiteral('#1E90FF')!;
  assert.deepEqual([long.r, long.g, long.b], [30, 144, 255]);
  assert.equal(long.a, undefined);
  const longAlpha = parseColourLiteral('#ff000080')!;
  assert.ok(Math.abs(longAlpha.a! - 128 / 255) < 1e-9);
});

test('rgb/rgba parsing: commas, percents, modern space and slash form', () => {
  assert.deepEqual(
    (() => { const c = parseColourLiteral('rgb(30, 144, 255)')!; return [c.r, c.g, c.b, c.a]; })(),
    [30, 144, 255, undefined],
  );
  assert.equal(parseColourLiteral('rgba(255, 0, 0, 0.5)')!.a, 0.5);
  assert.equal(parseColourLiteral('rgba(255, 0, 0, 50%)')!.a, 0.5);
  const percent = parseColourLiteral('rgb(100%, 0%, 50%)')!;
  assert.deepEqual([percent.r, percent.g, percent.b], [255, 0, 128]);
  const modern = parseColourLiteral('rgb(30 144 255 / 25%)')!;
  assert.deepEqual([modern.r, modern.g, modern.b, modern.a], [30, 144, 255, 0.25]);
});

test('hsl/hsla parsing: degrees, turn, alpha, hue wraps', () => {
  const lime = parseColourLiteral('hsl(120, 100%, 50%)')!;
  assert.deepEqual([lime.r, lime.g, lime.b], [0, 255, 0]);
  const cyan = parseColourLiteral('hsl(0.5turn, 100%, 50%)')!;
  assert.deepEqual([cyan.r, cyan.g, cyan.b], [0, 255, 255]);
  assert.equal(parseColourLiteral('hsla(240, 100%, 50%, 0.25)')!.a, 0.25);
  const wrapped = parseColourLiteral('hsl(480, 100%, 50%)')!;
  assert.deepEqual([wrapped.r, wrapped.g, wrapped.b], [0, 255, 0]);
  const grey = parseColourLiteral('hsl(0, 0%, 50%)')!;
  assert.deepEqual([grey.r, grey.g, grey.b], [128, 128, 128]);
});

test('named and Flutter colours parse; transparent has alpha zero', () => {
  assert.deepEqual(
    (() => { const c = parseColourLiteral('dodgerblue')!; return [c.r, c.g, c.b]; })(),
    [30, 144, 255],
  );
  assert.equal(parseColourLiteral('Dark Blue')!.b, 139);
  assert.equal(parseColourLiteral('darkgray')!.r, 169);
  assert.equal(parseColourLiteral('transparent')!.a, 0);
  const flutterHex = parseColourLiteral('Color(0xFF1E90FF)')!;
  assert.deepEqual([flutterHex.r, flutterHex.g, flutterHex.b, flutterHex.a], [30, 144, 255, 1]);
  const flutterAlpha = parseColourLiteral('const Color(0x801E90FF)')!;
  assert.ok(Math.abs(flutterAlpha.a! - 128 / 255) < 1e-9);
  assert.equal(parseColourLiteral('Color.fromARGB(128, 255, 0, 0)')!.r, 255);
  assert.equal(parseColourLiteral('Color.fromRGBO(255, 0, 0, 0.5)')!.a, 0.5);
  const materialRed = parseColourLiteral('Colors.red')!;
  assert.deepEqual([materialRed.r, materialRed.g, materialRed.b], [244, 67, 54]);
  assert.equal(parseColourLiteral('Colors.deepPurple')!.kind, 'flutterNamed');
  assert.equal(parseColourLiteral('Colors.transparent')!.a, 0);
});

test('invalid literals are refused, never clamped or partially read', () => {
  for (const bad of [
    '#12345',
    '#1234567',
    '#ggg',
    '#',
    'rgb(300, 0, 0)',
    'rgb(1, 2)',
    'rgb(1, 2, 3, 4, 5)',
    'rgba(0, 0, 0, 2)',
    'rgb(120%, 0%, 0%)',
    'hsl(120, 100, 50)',
    'hsl(120, 120%, 50%)',
    'Color(0x123)',
    'Color(0xFF12345)',
    'Colors.notacolour',
    'reddish',
    'not a colour',
    '',
  ]) {
    assert.equal(parseColourLiteral(bad), undefined, `"${bad}" refused`);
  }
});

test('nearest named colour: exact, near, and grey spelling preferred', () => {
  const exact = nearestNamedColour({ r: 30, g: 144, b: 255 });
  assert.deepEqual([exact.name, exact.exact], ['dodger blue', true]);
  const near = nearestNamedColour({ r: 31, g: 145, b: 254 });
  assert.deepEqual([near.name, near.exact], ['dodger blue', false]);
  assert.equal(nearestNamedColour({ r: 254, g: 10, b: 10 }).name, 'red');
  assert.equal(nearestNamedColour({ r: 128, g: 128, b: 128 }).name, 'grey');
  assert.equal(nearestNamedColour({ r: 0, g: 0, b: 0 }).name, 'black');
  assert.equal(nearestNamedColour({ r: 255, g: 255, b: 255 }).name, 'white');
});

test('lightness words follow perceived lightness, not channel max', () => {
  assert.equal(lightnessWord({ r: 0, g: 0, b: 0 }), 'very dark');
  assert.equal(lightnessWord({ r: 255, g: 255, b: 255 }), 'very light');
  assert.equal(lightnessWord({ r: 255, g: 255, b: 0 }), 'very light');
  assert.equal(lightnessWord({ r: 0, g: 0, b: 255 }), 'dark');
  assert.equal(lightnessWord({ r: 255, g: 0, b: 0 }), 'medium');
  assert.equal(lightnessWord({ r: 128, g: 128, b: 128 }), 'medium');
  assert.equal(lightnessWord({ r: 173, g: 216, b: 230 }), 'light');
});

test('WCAG contrast on known pairs: black/white is 21', () => {
  const black = { r: 0, g: 0, b: 0 };
  const white = { r: 255, g: 255, b: 255 };
  assert.ok(Math.abs(contrastRatio(black, white) - 21) < 1e-9);
  assert.ok(Math.abs(contrastRatio(white, black) - 21) < 1e-9);
  assert.equal(contrastRatio(white, white), 1);
  // Pure red on white is the textbook ~4.0.
  assert.ok(Math.abs(contrastRatio({ r: 255, g: 0, b: 0 }, white) - 4.0) < 0.01);
  // #767676 is the lightest grey passing AA normal on white; #777777 fails.
  assert.ok(contrastRatio({ r: 0x76, g: 0x76, b: 0x76 }, white) >= 4.5);
  assert.ok(contrastRatio({ r: 0x77, g: 0x77, b: 0x77 }, white) < 4.5);
  // Translucent black at 50% over white composites to a mid grey.
  const half = contrastRatio({ r: 0, g: 0, b: 0, a: 0.5 }, white);
  assert.ok(half > 3.9 && half < 4.1, `half-black ratio ${half}`);
});

test('WCAG verdict thresholds for AA/AAA, normal and large', () => {
  assert.deepEqual(wcagVerdict(21), {
    aaNormal: true, aaLarge: true, aaaNormal: true, aaaLarge: true,
  });
  assert.deepEqual(wcagVerdict(4.5), {
    aaNormal: true, aaLarge: true, aaaNormal: false, aaaLarge: true,
  });
  assert.deepEqual(wcagVerdict(3), {
    aaNormal: false, aaLarge: true, aaaNormal: false, aaaLarge: false,
  });
  assert.deepEqual(wcagVerdict(1), {
    aaNormal: false, aaLarge: false, aaaNormal: false, aaaLarge: false,
  });
});

test('finding colours in text: all forms, no doubles, no partial hex', () => {
  const line =
    'a { color: #1e90ff; background: rgb(255, 0, 0); border-color: tomato; }';
  const found = findColoursInText(line);
  assert.deepEqual(found.map((c) => c.text), ['#1e90ff', 'rgb(255, 0, 0)', 'tomato']);
  const flutter = findColoursInText('color: Colors.red, other: Color(0xFF00FF00)');
  assert.deepEqual(flutter.map((c) => c.text), ['Colors.red', 'Color(0xFF00FF00)']);
  // A 5- or 7-digit hex is not read as a shorter colour inside it.
  assert.equal(findColoursInText('x: #12345; y: #1234567;').length, 0);
  // Out-of-range rgb is skipped whole.
  assert.equal(findColoursInText('x: rgb(300, 0, 0);').length, 0);
});

test('named colours only in value position, never variables or keys', () => {
  assert.equal(findColoursInText('const red = getRed();').length, 0);
  assert.equal(findColoursInText('return obj.red;').length, 0);
  assert.equal(findColoursInText('const palette = { red: 1, blue: 2 };').length, 0);
  assert.deepEqual(
    findColoursInText("const palette = ['red', 'blue'];").map((c) => c.text),
    ['red', 'blue'],
  );
  assert.deepEqual(
    findColoursInText('fill="tomato"').map((c) => c.text),
    ['tomato'],
  );
});

test('colour near offset: containing wins, else nearest on the line', () => {
  const line = 'color: #ff0000; background: #0000ff;';
  assert.equal(colourNearOffset(line, line.indexOf('#ff0000') + 2)!.text, '#ff0000');
  assert.equal(colourNearOffset(line, 0)!.text, '#ff0000');
  assert.equal(colourNearOffset(line, line.length - 1)!.text, '#0000ff');
  assert.equal(colourNearOffset('const x = 1;', 3), undefined);
});

test('collecting a file groups duplicates across formats, with lines', () => {
  const text = [
    'a { color: #f00; }',
    'b { color: rgb(255, 0, 0); background: #0000ff; }',
    'c { color: red; }',
  ].join('\n');
  const { groups, total } = collectColours(text);
  assert.equal(total, 4);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, 'red');
  assert.equal(groups[0].count, 3);
  assert.equal(groups[0].firstLine, 1);
  assert.equal(groups[1].name, 'blue');
  assert.equal(groups[1].firstLine, 2);
});

test('spoken file list is capped and says how many were left out', () => {
  const hexes = Array.from({ length: 15 }, (_, i) =>
    `c${i} { color: #${(i * 16).toString(16).padStart(2, '0')}0000; }`,
  ).join('\n');
  const spoken = formatColourList(hexes, 'theme.css');
  assert.match(spoken, /^15 colours in theme\.css, 15 distinct\./);
  assert.match(spoken, /And 3 more distinct colours not listed\.$/);
  assert.equal(formatColourList('const x = 1;', 'a.js'), 'No colours found in a.js.');
  assert.match(formatColourList('a { color: #f00; }', 'a.css', 'hi'), /कुल 1 रंग/);
});

test('spoken description: name, hex, lightness, alpha, Hindi answer', () => {
  assert.match(
    formatColourDescription(parseColourLiteral('#1e90ff')!),
    /^Dodger blue\. Hex 1E90FF, medium\. Red 30, green 144, blue 255\.$/,
  );
  assert.match(
    formatColourDescription(parseColourLiteral('rgb(31, 145, 254)')!),
    /^Closest named colour is dodger blue\..*Written as rgb\(31, 145, 254\)\.$/,
  );
  assert.match(
    formatColourDescription(parseColourLiteral('rgba(255, 0, 0, 0.5)')!),
    /Alpha 50 percent, 50 percent transparent\./,
  );
  assert.match(
    formatColourDescription(parseColourLiteral('Colors.red')!),
    /^Flutter Colors\.red, closest named colour /,
  );
  const hindi = formatColourDescription(parseColourLiteral('#1e90ff')!, 'hi');
  assert.match(hindi, /dodger blue/);
  assert.match(hindi, /मध्यम/);
  assert.match(hindi, /लाल 30/);
});

test('spoken contrast carries ratio and all four verdicts, both languages', () => {
  const black = parseColourLiteral('black')!;
  const white = parseColourLiteral('white')!;
  assert.equal(
    formatContrast({ colour: black, label: 'black' }, { colour: white, label: 'white' }),
    'Contrast between black and white is 21 to 1. AA normal text pass, ' +
      'AA large text pass, AAA normal text pass, AAA large text pass.',
  );
  const red = parseColourLiteral('red')!;
  const spoken = formatContrast(
    { colour: red, label: 'red' },
    { colour: white, label: 'white' },
  );
  assert.match(spoken, /is 4 to 1\./);
  assert.match(spoken, /AA normal text fail, AA large text pass/);
  const hindi = formatContrast(
    { colour: black, label: 'black', labelHi: 'काला' },
    { colour: white, label: 'white', labelHi: 'सफेद' },
    'hi',
  );
  assert.match(hindi, /काला और सफेद का कंट्रास्ट 21 अनुपात 1 है/);
  assert.match(hindi, /AA सामान्य टेक्स्ट पास/);
});

test('spoken colours resolve: names, Hindi words, hash hex; unknown refused', () => {
  assert.equal(parseSpokenColour('dark blue')!.label, 'dark blue');
  assert.equal(parseSpokenColour('laal')!.label, 'red');
  assert.equal(parseSpokenColour('लाल')!.labelHi, 'लाल');
  assert.equal(parseSpokenColour('safed')!.label, 'white');
  assert.equal(parseSpokenColour('hash ff0000')!.label, 'hex FF0000');
  assert.equal(parseSpokenColour('#00ff00')!.label, 'hex 00FF00');
  assert.equal(parseSpokenColour('ff0000')!.colour.r, 255);
  assert.equal(parseSpokenColour('bluish purple-ish'), undefined);
  assert.equal(parseSpokenColour('button'), undefined);
  assert.equal(parseSpokenColour(''), undefined);
});

test('phrases: English with both spellings', () => {
  for (const phrase of [
    'what colour is this',
    'what color is this',
    'which colour is this',
    'describe this color',
    'colour at cursor',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'colourAtCursor', language: 'en',
    }, phrase);
  }
  assert.deepEqual(parseVoiceCommand('list colours in this file'), {
    type: 'listColoursInFile', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('list colors in this file'), {
    type: 'listColoursInFile', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('contrast of this colour with white'), {
    type: 'colourContrast', against: 'white', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('contrast with black'), {
    type: 'colourContrast', against: 'black', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('is this color readable on white'), {
    type: 'colourContrast', against: 'white', language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('contrast between red and white'), {
    type: 'colourContrastBetween', first: 'red', second: 'white', language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('what is the contrast between dark blue and white'),
    {
      type: 'colourContrastBetween',
      first: 'dark blue',
      second: 'white',
      language: 'en',
    },
  );
  assert.deepEqual(parseVoiceCommand('contrast of hash ff0000 with black'), {
    type: 'colourContrastBetween',
    first: 'hash ff0000',
    second: 'black',
    language: 'en',
  });
});

test('phrases: Hindi and Hinglish ask, Hindi answer', () => {
  for (const phrase of [
    'yeh kaunsa rang hai',
    'ye kaun sa rang hai',
    'iska rang batao',
    'यह कौन सा रंग है',
    'इसका रंग बताओ',
    'कर्सर पर कौन सा रंग है',
  ]) {
    assert.deepEqual(parseVoiceCommand(phrase), {
      type: 'colourAtCursor', language: 'hi',
    }, phrase);
  }
  assert.deepEqual(parseVoiceCommand('is file ke rang batao'), {
    type: 'listColoursInFile', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('इस फाइल में कौन से रंग हैं'), {
    type: 'listColoursInFile', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('safed ke saath contrast batao'), {
    type: 'colourContrast', against: 'white', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('काले के साथ कंट्रास्ट बताओ'), {
    type: 'colourContrast', against: 'black', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('laal aur safed ka contrast'), {
    type: 'colourContrastBetween', first: 'laal', second: 'safed', language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('लाल और सफेद का कंट्रास्ट बताओ'), {
    type: 'colourContrastBetween', first: 'लाल', second: 'सफेद', language: 'hi',
  });
});

test('negations are refused, never read as the command they negate', () => {
  for (const phrase of [
    'do not tell me what colour is this',
    "don't list colours in this file",
    'never describe this colour',
    'rang mat batao',
    'रंग मत बताओ',
    'contrast mat batao',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
});

test('neighbours are not hijacked', () => {
  assert.equal(parseVoiceCommand('turn on high contrast').type, 'highContrastOn');
  assert.equal(parseVoiceCommand('turn off high contrast').type, 'highContrastOff');
  assert.equal(parseVoiceCommand('dark theme').type, 'setTheme');
  assert.equal(parseVoiceCommand('light theme').type, 'setTheme');
  assert.equal(parseVoiceCommand('read this line').type, 'readLine');
  assert.equal(parseVoiceCommand('list errors').type, 'listErrors');
  assert.notEqual(parseVoiceCommand('what is this').type, 'colourAtCursor');
  assert.notEqual(
    parseVoiceCommand('what colour theme is this').type,
    'colourAtCursor',
  );
  assert.equal(parseVoiceCommand('help with colour').type, 'help');
  assert.equal(parseVoiceCommand('help with display').type, 'help');
});
