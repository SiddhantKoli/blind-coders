/**
 * Colour reader — pure TypeScript, no VS Code dependency.
 *
 * A low-vision (or blind) developer meets colour literals all day —
 * `#1e90ff`, `rgb(30, 144, 255)`, `Colors.red` — and none of them
 * say what they look like. This module parses every common literal
 * form, names the nearest CSS named colour by perceptual distance,
 * describes lightness, computes WCAG contrast ratios with AA/AAA
 * verdicts, and collects every colour in a file grouped by value.
 * colourHandlers.ts owns the editor wiring; colourPhrase.ts owns
 * the spoken phrases.
 *
 * Honest limits: a bare `#abc` could be a CSS id selector rather
 * than a colour, and a named colour is only recognised in value
 * position (`color: red`, `'red'`) so variables called `red` are
 * not counted — which also means `return red` is not read as a
 * colour. Invalid literals (out-of-range channels, wrong hex
 * length) are refused, never clamped into a different colour.
 */

export type ColourLanguage = 'en' | 'hi';

export interface Rgba {
  r: number;
  g: number;
  b: number;
  /** 0–1, only when the literal actually carried an alpha. */
  a?: number;
}

export type ColourKind =
  | 'hex'
  | 'rgb'
  | 'hsl'
  | 'named'
  | 'flutterHex'
  | 'flutterNamed';

export interface ParsedColour extends Rgba {
  kind: ColourKind;
  /** The literal as written, e.g. `rgb(30, 144, 255)`. */
  text: string;
  hasAlpha: boolean;
}

export interface FoundColour extends ParsedColour {
  start: number;
  end: number;
}

/**
 * CSS named colours (CSS Color 4), display name + hex. The display
 * name is spaced ("dodger blue") so TTS reads it as words; lookup
 * keys squash the spaces out.
 */
const NAMED_TABLE =
  'alice blue:f0f8ff,antique white:faebd7,aqua:00ffff,aquamarine:7fffd4,' +
  'azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,black:000000,' +
  'blanched almond:ffebcd,blue:0000ff,blue violet:8a2be2,brown:a52a2a,' +
  'burly wood:deb887,cadet blue:5f9ea0,chartreuse:7fff00,chocolate:d2691e,' +
  'coral:ff7f50,cornflower blue:6495ed,cornsilk:fff8dc,crimson:dc143c,' +
  'cyan:00ffff,dark blue:00008b,dark cyan:008b8b,dark goldenrod:b8860b,' +
  'dark grey:a9a9a9,dark green:006400,dark khaki:bdb76b,' +
  'dark magenta:8b008b,dark olive green:556b2f,dark orange:ff8c00,' +
  'dark orchid:9932cc,dark red:8b0000,dark salmon:e9967a,' +
  'dark sea green:8fbc8f,dark slate blue:483d8b,dark slate grey:2f4f4f,' +
  'dark turquoise:00ced1,dark violet:9400d3,deep pink:ff1493,' +
  'deep sky blue:00bfff,dim grey:696969,dodger blue:1e90ff,' +
  'firebrick:b22222,floral white:fffaf0,forest green:228b22,' +
  'fuchsia:ff00ff,gainsboro:dcdcdc,ghost white:f8f8ff,gold:ffd700,' +
  'goldenrod:daa520,grey:808080,green:008000,green yellow:adff2f,' +
  'honeydew:f0fff0,hot pink:ff69b4,indian red:cd5c5c,indigo:4b0082,' +
  'ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,lavender blush:fff0f5,' +
  'lawn green:7cfc00,lemon chiffon:fffacd,light blue:add8e6,' +
  'light coral:f08080,light cyan:e0ffff,light goldenrod yellow:fafad2,' +
  'light grey:d3d3d3,light green:90ee90,light pink:ffb6c1,' +
  'light salmon:ffa07a,light sea green:20b2aa,light sky blue:87cefa,' +
  'light slate grey:778899,light steel blue:b0c4de,light yellow:ffffe0,' +
  'lime:00ff00,lime green:32cd32,linen:faf0e6,magenta:ff00ff,' +
  'maroon:800000,medium aquamarine:66cdaa,medium blue:0000cd,' +
  'medium orchid:ba55d3,medium purple:9370db,medium sea green:3cb371,' +
  'medium slate blue:7b68ee,medium spring green:00fa9a,' +
  'medium turquoise:48d1cc,medium violet red:c71585,midnight blue:191970,' +
  'mint cream:f5fffa,misty rose:ffe4e1,moccasin:ffe4b5,' +
  'navajo white:ffdead,navy:000080,old lace:fdf5e6,olive:808000,' +
  'olive drab:6b8e23,orange:ffa500,orange red:ff4500,orchid:da70d6,' +
  'pale goldenrod:eee8aa,pale green:98fb98,pale turquoise:afeeee,' +
  'pale violet red:db7093,papaya whip:ffefd5,peach puff:ffdab9,' +
  'peru:cd853f,pink:ffc0cb,plum:dda0dd,powder blue:b0e0e6,purple:800080,' +
  'rebecca purple:663399,red:ff0000,rosy brown:bc8f8f,royal blue:4169e1,' +
  'saddle brown:8b4513,salmon:fa8072,sandy brown:f4a460,' +
  'sea green:2e8b57,sea shell:fff5ee,sienna:a0522d,silver:c0c0c0,' +
  'sky blue:87ceeb,slate blue:6a5acd,slate grey:708090,snow:fffafa,' +
  'spring green:00ff7f,steel blue:4682b4,tan:d2b48c,teal:008080,' +
  'thistle:d8bfd8,tomato:ff6347,turquoise:40e0d0,violet:ee82ee,' +
  'wheat:f5deb3,white:ffffff,white smoke:f5f5f5,yellow:ffff00,' +
  'yellow green:9acd32';

export interface NamedColour {
  name: string;
  r: number;
  g: number;
  b: number;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

export const NAMED_COLOURS: NamedColour[] = NAMED_TABLE.split(',').map(
  (entry) => {
    const [name, hex] = entry.split(':');
    return { name, ...hexToRgb(hex) };
  },
);

/** Squashed lookup key: "dodger blue" / "dodgerblue" / "dodger-blue". */
function squash(name: string): string {
  return name.toLowerCase().replace(/[\s-]+/g, '');
}

const NAMED_BY_KEY = new Map<string, NamedColour>();
for (const colour of NAMED_COLOURS) {
  NAMED_BY_KEY.set(squash(colour.name), colour);
  // American grey spellings resolve to the same colour.
  if (colour.name.includes('grey')) {
    NAMED_BY_KEY.set(squash(colour.name.replace(/grey/g, 'gray')), colour);
  }
}

/** Flutter `Colors.*` (Material palette), name as written in Dart. */
const FLUTTER_COLOURS: Record<string, string> = {
  red: 'f44336',
  pink: 'e91e63',
  purple: '9c27b0',
  deepPurple: '673ab7',
  indigo: '3f51b5',
  blue: '2196f3',
  lightBlue: '03a9f4',
  cyan: '00bcd4',
  teal: '009688',
  green: '4caf50',
  lightGreen: '8bc34a',
  lime: 'cddc39',
  yellow: 'ffeb3b',
  amber: 'ffc107',
  orange: 'ff9800',
  deepOrange: 'ff5722',
  brown: '795548',
  grey: '9e9e9e',
  gray: '9e9e9e',
  blueGrey: '607d8b',
  blueGray: '607d8b',
  black: '000000',
  white: 'ffffff',
  redAccent: 'ff5252',
  pinkAccent: 'ff4081',
  purpleAccent: 'e040fb',
  deepPurpleAccent: '7c4dff',
  indigoAccent: '536dfe',
  blueAccent: '448aff',
  lightBlueAccent: '40c4ff',
  cyanAccent: '18ffff',
  tealAccent: '14ffda',
  greenAccent: '69f0ae',
  lightGreenAccent: 'b2ff59',
  limeAccent: 'eeff41',
  yellowAccent: 'ffff00',
  amberAccent: 'ffd740',
  orangeAccent: 'ffab40',
  deepOrangeAccent: 'ff6e40',
};

function clamp255(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/** A channel: `255`, `12.5`, or `50%`. Out of range is refused. */
function parseChannel(token: string): number | undefined {
  const percent = /^(\d+(?:\.\d+)?)%$/.exec(token);
  if (percent) {
    const value = Number(percent[1]);
    return value <= 100 ? clamp255((value / 100) * 255) : undefined;
  }
  if (!/^\d+(?:\.\d+)?$/.test(token)) {
    return undefined;
  }
  const value = Number(token);
  return value <= 255 ? clamp255(value) : undefined;
}

/** An alpha: `0.5`, `1`, or `50%`. Out of range is refused. */
function parseAlpha(token: string): number | undefined {
  const percent = /^(\d+(?:\.\d+)?)%$/.exec(token);
  if (percent) {
    const value = Number(percent[1]);
    return value <= 100 ? value / 100 : undefined;
  }
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token)) {
    return undefined;
  }
  const value = Number(token);
  return value <= 1 ? value : undefined;
}

/** Split a function body: comma form, or space form with `/ alpha`. */
function splitFunctionArgs(body: string): string[] | undefined {
  if (body.includes(',')) {
    const parts = body.split(',').map((part) => part.trim());
    return parts.every((part) => part.length > 0) ? parts : undefined;
  }
  const [main, alpha, ...rest] = body.split('/').map((part) => part.trim());
  if (rest.length > 0 || !main) {
    return undefined;
  }
  const parts = main.split(/\s+/);
  if (alpha !== undefined) {
    if (!alpha) {
      return undefined;
    }
    parts.push(alpha);
  }
  return parts;
}

function parseRgbFunction(text: string): ParsedColour | undefined {
  const match = /^rgba?\(\s*(.+?)\s*\)$/i.exec(text);
  if (!match) {
    return undefined;
  }
  const parts = splitFunctionArgs(match[1]);
  if (!parts || (parts.length !== 3 && parts.length !== 4)) {
    return undefined;
  }
  const channels = parts.slice(0, 3).map(parseChannel);
  if (channels.some((channel) => channel === undefined)) {
    return undefined;
  }
  let a: number | undefined;
  if (parts.length === 4) {
    a = parseAlpha(parts[3]);
    if (a === undefined) {
      return undefined;
    }
  }
  return {
    r: channels[0]!,
    g: channels[1]!,
    b: channels[2]!,
    a,
    kind: 'rgb',
    text,
    hasAlpha: parts.length === 4,
  };
}

export function hslToRgb(
  h: number,
  s: number,
  l: number,
): { r: number; g: number; b: number } {
  const hue = ((h % 360) + 360) % 360;
  const sat = s / 100;
  const light = l / 100;
  const chroma = (1 - Math.abs(2 * light - 1)) * sat;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - chroma / 2;
  let rgb: [number, number, number];
  if (hue < 60) rgb = [chroma, x, 0];
  else if (hue < 120) rgb = [x, chroma, 0];
  else if (hue < 180) rgb = [0, chroma, x];
  else if (hue < 240) rgb = [0, x, chroma];
  else if (hue < 300) rgb = [x, 0, chroma];
  else rgb = [chroma, 0, x];
  return {
    r: clamp255((rgb[0] + m) * 255),
    g: clamp255((rgb[1] + m) * 255),
    b: clamp255((rgb[2] + m) * 255),
  };
}

function parseHslFunction(text: string): ParsedColour | undefined {
  const match = /^hsla?\(\s*(.+?)\s*\)$/i.exec(text);
  if (!match) {
    return undefined;
  }
  const parts = splitFunctionArgs(match[1]);
  if (!parts || (parts.length !== 3 && parts.length !== 4)) {
    return undefined;
  }
  const hueMatch =
    /^(-?\d+(?:\.\d+)?)(deg|grad|rad|turn)?$/i.exec(parts[0]);
  if (!hueMatch) {
    return undefined;
  }
  let hue = Number(hueMatch[1]);
  const unit = (hueMatch[2] ?? 'deg').toLowerCase();
  if (unit === 'turn') hue *= 360;
  else if (unit === 'rad') hue *= 180 / Math.PI;
  else if (unit === 'grad') hue *= 0.9;
  const percents = parts.slice(1, 3).map((token) => {
    const percent = /^(\d+(?:\.\d+)?)%$/.exec(token);
    if (!percent) {
      return undefined;
    }
    const value = Number(percent[1]);
    return value <= 100 ? value : undefined;
  });
  if (percents.some((value) => value === undefined)) {
    return undefined;
  }
  let a: number | undefined;
  if (parts.length === 4) {
    a = parseAlpha(parts[3]);
    if (a === undefined) {
      return undefined;
    }
  }
  return {
    ...hslToRgb(hue, percents[0]!, percents[1]!),
    a,
    kind: 'hsl',
    text,
    hasAlpha: parts.length === 4,
  };
}

function parseHex(text: string): ParsedColour | undefined {
  const match = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(
    text,
  );
  if (!match) {
    return undefined;
  }
  const hex = match[1];
  if (hex.length <= 4) {
    const [r, g, b, a] = [...hex].map((digit) => parseInt(digit + digit, 16));
    return {
      r,
      g,
      b,
      a: hex.length === 4 ? a / 255 : undefined,
      kind: 'hex',
      text,
      hasAlpha: hex.length === 4,
    };
  }
  return {
    ...hexToRgb(hex),
    a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : undefined,
    kind: 'hex',
    text,
    hasAlpha: hex.length === 8,
  };
}

function parseFlutter(text: string): ParsedColour | undefined {
  const hexMatch =
    /^(?:const\s+)?Color\(\s*0x([0-9a-fA-F]{6}|[0-9a-fA-F]{8})\s*\)$/.exec(
      text,
    );
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 8) {
      // Dart packs alpha first: 0xAARRGGBB.
      return {
        ...hexToRgb(hex.slice(2)),
        a: parseInt(hex.slice(0, 2), 16) / 255,
        kind: 'flutterHex',
        text,
        hasAlpha: true,
      };
    }
    return { ...hexToRgb(hex), kind: 'flutterHex', text, hasAlpha: false };
  }
  const argb =
    /^(?:const\s+)?Color\.fromARGB\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(
      text,
    );
  if (argb) {
    const [a, r, g, b] = argb.slice(1).map(Number);
    if ([a, r, g, b].some((value) => value > 255)) {
      return undefined;
    }
    return { r, g, b, a: a / 255, kind: 'flutterHex', text, hasAlpha: true };
  }
  const rgbo =
    /^(?:const\s+)?Color\.fromRGBO\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d+(?:\.\d+)?|\.\d+)\s*\)$/.exec(
      text,
    );
  if (rgbo) {
    const [r, g, b] = rgbo.slice(1, 4).map(Number);
    const a = Number(rgbo[4]);
    if ([r, g, b].some((value) => value > 255) || a > 1) {
      return undefined;
    }
    return { r, g, b, a, kind: 'flutterHex', text, hasAlpha: true };
  }
  const named = /^Colors\.([A-Za-z]+)$/.exec(text);
  if (named) {
    if (named[1] === 'transparent') {
      return {
        r: 0,
        g: 0,
        b: 0,
        a: 0,
        kind: 'flutterNamed',
        text,
        hasAlpha: true,
      };
    }
    const hex = FLUTTER_COLOURS[named[1]];
    if (hex) {
      return { ...hexToRgb(hex), kind: 'flutterNamed', text, hasAlpha: false };
    }
  }
  return undefined;
}

/**
 * Parse one colour literal exactly as written. Anything that is not
 * a whole, valid literal returns undefined — `#12345`, `rgb(300, 0,
 * 0)` and `hsl(120, 100, 50)` (missing percents) are all refused.
 */
export function parseColourLiteral(raw: string): ParsedColour | undefined {
  const text = raw.trim().replace(/;$/, '').trim();
  if (!text) {
    return undefined;
  }
  if (text.startsWith('#')) {
    return parseHex(text);
  }
  if (/^rgba?\(/i.test(text)) {
    return parseRgbFunction(text);
  }
  if (/^hsla?\(/i.test(text)) {
    return parseHslFunction(text);
  }
  if (/^(?:const\s+)?Color/.test(text)) {
    return parseFlutter(text);
  }
  if (squash(text) === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0, kind: 'named', text, hasAlpha: true };
  }
  const named = NAMED_BY_KEY.get(squash(text));
  if (named) {
    return {
      r: named.r,
      g: named.g,
      b: named.b,
      kind: 'named',
      text,
      hasAlpha: false,
    };
  }
  return undefined;
}

/**
 * Every colour literal in a chunk of text, in order, non-overlapping.
 * Named colours only count in value position (after `:`, `=`, `(`,
 * a quote…) and never as a property key or call, so `const red = …`
 * and `obj.red` stay variables, while `color: red` is a colour.
 */
export function findColoursInText(text: string): FoundColour[] {
  const found: FoundColour[] = [];
  const push = (
    parsed: ParsedColour | undefined,
    start: number,
    end: number,
  ) => {
    if (parsed) {
      found.push({ ...parsed, start, end });
    }
  };

  for (const match of text.matchAll(/\bColors\.[A-Za-z]+\b/g)) {
    push(parseFlutter(match[0]), match.index, match.index + match[0].length);
  }
  for (const match of text.matchAll(
    /\b(?:const\s+)?Color(?:\.(?:fromARGB|fromRGBO))?\([^()]*\)/g,
  )) {
    push(parseFlutter(match[0]), match.index, match.index + match[0].length);
  }
  for (const match of text.matchAll(/\b(?:rgba?|hsla?)\([^()]*\)/gi)) {
    push(
      parseColourLiteral(match[0]),
      match.index,
      match.index + match[0].length,
    );
  }
  for (const match of text.matchAll(
    /(?<![\w#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/g,
  )) {
    push(parseHex(match[0]), match.index, match.index + match[0].length);
  }

  const names = [...NAMED_BY_KEY.keys(), 'transparent'].sort(
    (a, b) => b.length - a.length,
  );
  const namedPattern = new RegExp(`\\b(?:${names.join('|')})\\b`, 'gi');
  for (const match of text.matchAll(namedPattern)) {
    const start = match.index;
    const end = start + match[0].length;
    // Value position only: walk back over spaces and one quote.
    let before = start - 1;
    while (before >= 0 && /\s/.test(text[before])) {
      before -= 1;
    }
    if (before >= 0 && /['"`]/.test(text[before])) {
      before -= 1;
      while (before >= 0 && /\s/.test(text[before])) {
        before -= 1;
      }
    }
    const prev = before >= 0 ? text[before] : '';
    if (!':=([{,'.includes(prev) && before >= 0) {
      continue;
    }
    // Not a property key (`red: 1`), call (`red()`) or member.
    let after = end;
    while (after < text.length && /\s/.test(text[after])) {
      after += 1;
    }
    if (after < text.length && ':().'.includes(text[after])) {
      continue;
    }
    push(parseColourLiteral(match[0]), start, end);
  }

  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: FoundColour[] = [];
  for (const colour of found) {
    if (kept.length === 0 || colour.start >= kept[kept.length - 1].end) {
      kept.push(colour);
    }
  }
  return kept;
}

/**
 * The colour at the cursor, or the nearest one on the same chunk
 * (the handler passes one line, so "near" means on this line).
 */
export function colourNearOffset(
  text: string,
  offset: number,
): FoundColour | undefined {
  const colours = findColoursInText(text);
  let best: FoundColour | undefined;
  let bestDistance = Infinity;
  for (const colour of colours) {
    const distance =
      offset < colour.start
        ? colour.start - offset
        : offset > colour.end
          ? offset - colour.end
          : 0;
    if (distance < bestDistance) {
      best = colour;
      bestDistance = distance;
    }
  }
  return best;
}

/** Perceptual (redmean) distance — close enough to name a colour. */
function colourDistance(a: Rgba, b: Rgba): number {
  const redMean = (a.r + b.r) / 2;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(
    (2 + redMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - redMean) / 256) * db * db,
  );
}

export interface NearestName {
  name: string;
  exact: boolean;
  distance: number;
}

export function nearestNamedColour(colour: Rgba): NearestName {
  let best = NAMED_COLOURS[0];
  let bestDistance = Infinity;
  for (const candidate of NAMED_COLOURS) {
    const distance = colourDistance(colour, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return { name: best.name, exact: bestDistance === 0, distance: bestDistance };
}

export function toHex(colour: Rgba): string {
  const part = (value: number) =>
    clamp255(value).toString(16).padStart(2, '0').toUpperCase();
  return `${part(colour.r)}${part(colour.g)}${part(colour.b)}`;
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(colour: Rgba): number {
  const linear = (value: number) => {
    const channel = value / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : Math.pow((channel + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * linear(colour.r) +
    0.7152 * linear(colour.g) +
    0.0722 * linear(colour.b)
  );
}

export type LightnessWord =
  | 'very dark'
  | 'dark'
  | 'medium'
  | 'light'
  | 'very light';

/** Perceived lightness (CIE L* from luminance), in five spoken bands. */
export function lightnessWord(colour: Rgba): LightnessWord {
  const y = relativeLuminance(colour);
  const lStar = y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
  if (lStar < 15) return 'very dark';
  if (lStar < 35) return 'dark';
  if (lStar < 65) return 'medium';
  if (lStar < 85) return 'light';
  return 'very light';
}

/** A translucent colour as it actually appears over a background. */
export function compositeOver(foreground: Rgba, background: Rgba): Rgba {
  const a = foreground.a ?? 1;
  if (a >= 1) {
    return { r: foreground.r, g: foreground.g, b: foreground.b };
  }
  const mix = (fg: number, bg: number) => clamp255(fg * a + bg * (1 - a));
  return {
    r: mix(foreground.r, background.r),
    g: mix(foreground.g, background.g),
    b: mix(foreground.b, background.b),
  };
}

/** WCAG contrast ratio, 1 (identical) to 21 (black on white). */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const first = relativeLuminance(compositeOver(a, b));
  const second = relativeLuminance(compositeOver(b, a));
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface WcagVerdict {
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
  aaaLarge: boolean;
}

export function wcagVerdict(ratio: number): WcagVerdict {
  return {
    aaNormal: ratio >= 4.5,
    aaLarge: ratio >= 3,
    aaaNormal: ratio >= 7,
    aaaLarge: ratio >= 4.5,
  };
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const LIGHTNESS_HI: Record<LightnessWord, string> = {
  'very dark': 'बहुत गहरा',
  dark: 'गहरा',
  medium: 'मध्यम',
  light: 'हल्का',
  'very light': 'बहुत हल्का',
};

/** Spoken description: name, hex, lightness, channels, alpha. */
export function formatColourDescription(
  colour: ParsedColour,
  language: ColourLanguage = 'en',
): string {
  const nearest = nearestNamedColour(colour);
  const lightness = lightnessWord(colour);
  const alphaPercent =
    colour.a !== undefined ? Math.round(colour.a * 100) : undefined;
  if (language === 'hi') {
    const namePart =
      colour.kind === 'flutterNamed'
        ? `यह Flutter का ${colour.text} है, सबसे करीब नाम वाला रंग ${nearest.name} है।`
        : nearest.exact
          ? `यह रंग ${nearest.name} है।`
          : `सबसे करीब नाम वाला रंग ${nearest.name} है।`;
    let spoken = `${namePart} Hex ${toHex(colour)}, ${LIGHTNESS_HI[lightness]} है। लाल ${colour.r}, हरा ${colour.g}, नीला ${colour.b}।`;
    if (alphaPercent !== undefined && alphaPercent < 100) {
      spoken += ` Alpha ${alphaPercent} प्रतिशत है, यानी ${100 - alphaPercent} प्रतिशत पारदर्शी।`;
    } else if (colour.hasAlpha) {
      spoken += ' Alpha पूरा है, बिल्कुल अपारदर्शी।';
    }
    if (colour.kind === 'rgb' || colour.kind === 'hsl' || colour.kind === 'flutterHex') {
      spoken += ` कोड में ${colour.text} लिखा है।`;
    }
    return spoken;
  }
  const namePart =
    colour.kind === 'flutterNamed'
      ? `Flutter ${colour.text}, closest named colour ${nearest.name}.`
      : nearest.exact
        ? `${capitalise(nearest.name)}.`
        : `Closest named colour is ${nearest.name}.`;
  let spoken = `${namePart} Hex ${toHex(colour)}, ${lightness}. Red ${colour.r}, green ${colour.g}, blue ${colour.b}.`;
  if (alphaPercent !== undefined && alphaPercent < 100) {
    spoken += ` Alpha ${alphaPercent} percent, ${100 - alphaPercent} percent transparent.`;
  } else if (colour.hasAlpha) {
    spoken += ' Fully opaque.';
  }
  if (colour.kind === 'rgb' || colour.kind === 'hsl' || colour.kind === 'flutterHex') {
    spoken += ` Written as ${colour.text}.`;
  }
  return spoken;
}

export interface ColourSide {
  colour: Rgba & { hasAlpha?: boolean };
  label: string;
  labelHi?: string;
}

function formatRatio(ratio: number): string {
  return ratio.toFixed(2).replace(/\.?0+$/, '');
}

/** Spoken WCAG contrast between two labelled colours. */
export function formatContrast(
  first: ColourSide,
  second: ColourSide,
  language: ColourLanguage = 'en',
): string {
  const ratio = contrastRatio(first.colour, second.colour);
  const verdict = wcagVerdict(ratio);
  const translucent =
    (first.colour.a !== undefined && first.colour.a < 1) ||
    (second.colour.a !== undefined && second.colour.a < 1);
  if (language === 'hi') {
    const pass = (ok: boolean) => (ok ? 'पास' : 'फेल');
    let spoken =
      `${first.labelHi ?? first.label} और ${second.labelHi ?? second.label} का कंट्रास्ट ` +
      `${formatRatio(ratio)} अनुपात 1 है। ` +
      `AA सामान्य टेक्स्ट ${pass(verdict.aaNormal)}, AA बड़ा टेक्स्ट ${pass(verdict.aaLarge)}, ` +
      `AAA सामान्य टेक्स्ट ${pass(verdict.aaaNormal)}, AAA बड़ा टेक्स्ट ${pass(verdict.aaaLarge)}।`;
    if (translucent) {
      spoken += ' पारदर्शी रंग को दूसरे रंग के ऊपर रखकर हिसाब लगाया गया है।';
    }
    return spoken;
  }
  const pass = (ok: boolean) => (ok ? 'pass' : 'fail');
  let spoken =
    `Contrast between ${first.label} and ${second.label} is ${formatRatio(ratio)} to 1. ` +
    `AA normal text ${pass(verdict.aaNormal)}, AA large text ${pass(verdict.aaLarge)}, ` +
    `AAA normal text ${pass(verdict.aaaNormal)}, AAA large text ${pass(verdict.aaaLarge)}.`;
  if (translucent) {
    spoken += ' The translucent colour was composited over the other first.';
  }
  return spoken;
}

export interface ColourGroup {
  colour: ParsedColour;
  name: string;
  exactName: boolean;
  count: number;
  firstLine: number;
}

/** Every colour in the text, duplicates grouped, most used first. */
export function collectColours(text: string): {
  groups: ColourGroup[];
  total: number;
} {
  const byKey = new Map<string, ColourGroup & { firstOffset: number }>();
  const found = findColoursInText(text);
  for (const colour of found) {
    const alphaKey =
      colour.a === undefined ? '' : `/${Math.round(colour.a * 100)}`;
    const key = `${toHex(colour)}${alphaKey}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      const nearest = nearestNamedColour(colour);
      byKey.set(key, {
        colour,
        name: nearest.name,
        exactName: nearest.exact,
        count: 1,
        firstLine: text.slice(0, colour.start).split('\n').length,
        firstOffset: colour.start,
      });
    }
  }
  const groups = [...byKey.values()]
    .sort((a, b) => b.count - a.count || a.firstOffset - b.firstOffset)
    .map(({ firstOffset: _firstOffset, ...group }) => group);
  return { groups, total: found.length };
}

export const COLOUR_LIST_CAP = 12;

/** Spoken file colour list, capped so it stays one short utterance. */
export function formatColourList(
  text: string,
  fileName: string,
  language: ColourLanguage = 'en',
  cap: number = COLOUR_LIST_CAP,
): string {
  const { groups, total } = collectColours(text);
  if (total === 0) {
    return language === 'hi'
      ? `${fileName} में कोई रंग नहीं मिला।`
      : `No colours found in ${fileName}.`;
  }
  const shown = groups.slice(0, cap);
  const rest = groups.length - shown.length;
  if (language === 'hi') {
    const items = shown
      .map(
        (group) =>
          `${group.name}, hex ${toHex(group.colour)}, ${group.count} बार, पहली बार लाइन ${group.firstLine} पर`,
      )
      .join('; ');
    let spoken = `${fileName} में कुल ${total} रंग हैं, ${groups.length} अलग-अलग। ${items}।`;
    if (rest > 0) {
      spoken += ` और ${rest} अलग रंग और हैं जो नहीं बताए गए।`;
    }
    return spoken;
  }
  const items = shown
    .map(
      (group) =>
        `${group.name}, hex ${toHex(group.colour)}, ${group.count} ${group.count === 1 ? 'time' : 'times'}, first on line ${group.firstLine}`,
    )
    .join('; ');
  let spoken = `${total} ${total === 1 ? 'colour' : 'colours'} in ${fileName}, ${groups.length} distinct. ${items}.`;
  if (rest > 0) {
    spoken += ` And ${rest} more distinct ${rest === 1 ? 'colour' : 'colours'} not listed.`;
  }
  return spoken;
}

export function formatNoColourOnLine(
  language: ColourLanguage = 'en',
): string {
  return language === 'hi'
    ? 'इस लाइन पर कोई रंग नहीं मिला। कर्सर को किसी रंग पर रखिए, जैसे hash 1E90FF या rgb, या कहिए इस फाइल के रंग बताओ।'
    : 'No colour found on this line. Put the cursor on a colour like hash 1E90FF or an rgb value, or say list colours in this file.';
}

export function formatColourNoEditor(
  language: ColourLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई फाइल खुली नहीं है, इसलिए रंग नहीं पढ़ सकता।'
    : 'No file is open, so there is no colour to read.';
}

/** Hindi / Hinglish colour words a user might say in a contrast ask. */
const SPOKEN_HINDI: Record<string, { name: string; labelHi: string }> = {
  'लाल': { name: 'red', labelHi: 'लाल' },
  laal: { name: 'red', labelHi: 'लाल' },
  lal: { name: 'red', labelHi: 'लाल' },
  'नीला': { name: 'blue', labelHi: 'नीला' },
  neela: { name: 'blue', labelHi: 'नीला' },
  nila: { name: 'blue', labelHi: 'नीला' },
  'हरा': { name: 'green', labelHi: 'हरा' },
  hara: { name: 'green', labelHi: 'हरा' },
  'पीला': { name: 'yellow', labelHi: 'पीला' },
  peela: { name: 'yellow', labelHi: 'पीला' },
  pila: { name: 'yellow', labelHi: 'पीला' },
  'काला': { name: 'black', labelHi: 'काला' },
  kala: { name: 'black', labelHi: 'काला' },
  kaala: { name: 'black', labelHi: 'काला' },
  'सफेद': { name: 'white', labelHi: 'सफेद' },
  'सफ़ेद': { name: 'white', labelHi: 'सफेद' },
  safed: { name: 'white', labelHi: 'सफेद' },
  'गुलाबी': { name: 'pink', labelHi: 'गुलाबी' },
  gulabi: { name: 'pink', labelHi: 'गुलाबी' },
  'नारंगी': { name: 'orange', labelHi: 'नारंगी' },
  narangi: { name: 'orange', labelHi: 'नारंगी' },
  'बैंगनी': { name: 'purple', labelHi: 'बैंगनी' },
  baingani: { name: 'purple', labelHi: 'बैंगनी' },
  'भूरा': { name: 'brown', labelHi: 'भूरा' },
  bhura: { name: 'brown', labelHi: 'भूरा' },
  'धूसर': { name: 'grey', labelHi: 'धूसर' },
  'ग्रे': { name: 'grey', labelHi: 'ग्रे' },
  grey: { name: 'grey', labelHi: 'ग्रे' },
  'सुनहरा': { name: 'gold', labelHi: 'सुनहरा' },
  sunahra: { name: 'gold', labelHi: 'सुनहरा' },
  'आसमानी': { name: 'sky blue', labelHi: 'आसमानी' },
  aasmani: { name: 'sky blue', labelHi: 'आसमानी' },
};

const LABEL_HI: Record<string, string> = {
  white: 'सफेद',
  black: 'काला',
  red: 'लाल',
  blue: 'नीला',
  green: 'हरा',
  yellow: 'पीला',
  pink: 'गुलाबी',
  orange: 'नारंगी',
  purple: 'बैंगनी',
  brown: 'भूरा',
  grey: 'ग्रे',
  gold: 'सुनहरा',
};

export interface SpokenColour {
  colour: ParsedColour;
  label: string;
  labelHi?: string;
}

/**
 * A colour as spoken in "contrast between red and white": a named
 * colour (spaces optional, "dark blue"), a Hindi/Hinglish colour
 * word, `hash ff0000`, `#ff0000`, bare hex, or a full literal.
 */
export function parseSpokenColour(raw: string): SpokenColour | undefined {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/^(?:the\s+)?(?:colour|color|rang|रंग)\s+/, '')
    .replace(/[?.!]+$/, '')
    .trim();
  if (!text) {
    return undefined;
  }
  const hindi = SPOKEN_HINDI[text];
  if (hindi) {
    const colour = parseColourLiteral(hindi.name);
    if (colour) {
      return { colour, label: hindi.name, labelHi: hindi.labelHi };
    }
  }
  const hashSpoken = /^(?:hash|hex)\s+([0-9a-f]{3,8})$/.exec(text);
  const literal = hashSpoken
    ? parseColourLiteral(`#${hashSpoken[1]}`)
    : parseColourLiteral(text) ??
      (/^[0-9a-f]{3}$|^[0-9a-f]{6}$|^[0-9a-f]{8}$/.test(text)
        ? parseColourLiteral(`#${text}`)
        : undefined);
  if (!literal) {
    return undefined;
  }
  const nearest = nearestNamedColour(literal);
  const label =
    literal.kind === 'named' ? nearest.name : `hex ${toHex(literal)}`;
  return { colour: literal, label, labelHi: LABEL_HI[nearest.name] };
}
