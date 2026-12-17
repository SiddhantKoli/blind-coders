/**
 * EditorConfig reader — pure TypeScript, no VS Code dependency.
 * Parses .editorconfig files statically and speaks them: the root
 * setting, the sections and their properties, and the effective
 * formatting rules for one file after EditorConfig precedence
 * (nearer file wins, later section wins within a file, walking up
 * stops at root = true).
 *
 * Read-only by construction: nothing here writes a file, applies a
 * rule, or reformats anything. Unset properties are said unset,
 * never guessed from editor settings; unknown properties are named
 * as unknown and spoken as written. Malformed lines are reported
 * by number, never half-read silently.
 */

export type EditorconfigLanguage = 'en' | 'hi';

export const EDITORCONFIG_SECTION_CAP = 6;
export const EDITORCONFIG_PROPERTY_CAP = 6;
export const EDITORCONFIG_UNKNOWN_CAP = 4;

/** The properties the EditorConfig specification defines. */
export const EDITORCONFIG_KNOWN = [
  'indent_style',
  'indent_size',
  'tab_width',
  'end_of_line',
  'charset',
  'trim_trailing_whitespace',
  'insert_final_newline',
  'max_line_length',
] as const;

const KNOWN_SET = new Set<string>([...EDITORCONFIG_KNOWN, 'root']);

export function isEditorconfigName(name: string): boolean {
  return name === '.editorconfig';
}

export interface EditorconfigProperty {
  /** Lower-cased key, as EditorConfig keys are case-insensitive. */
  key: string;
  /** Value exactly as written (trimmed), spoken as written. */
  value: string;
  line: number;
}

export interface EditorconfigSection {
  glob: string;
  line: number;
  properties: EditorconfigProperty[];
}

export interface EditorconfigInfo {
  /** root = true/false from the preamble; undefined when not stated. */
  root?: boolean;
  /** Preamble properties other than root (not applied to files). */
  preamble: EditorconfigProperty[];
  sections: EditorconfigSection[];
  /** 1-based line numbers that did not parse. */
  malformed: number[];
}

function stripInlineComment(value: string): string {
  // A ; or # preceded by whitespace starts a comment; one glued to
  // the value (a charset or glob character) is part of the value.
  const match = /\s[;#]/.exec(value);
  return (match ? value.slice(0, match.index) : value).trim();
}

export function parseEditorconfig(text: string): EditorconfigInfo {
  const info: EditorconfigInfo = { preamble: [], sections: [], malformed: [] };
  let current: EditorconfigSection | undefined;
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  lines.forEach((rawLine, index) => {
    const line = index + 1;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) {
      return;
    }
    if (trimmed.startsWith('[')) {
      // The glob may itself contain ] inside a character class, so
      // the header ends at the last ] on the line.
      const close = trimmed.lastIndexOf(']');
      const glob = close > 0 ? trimmed.slice(1, close).trim() : '';
      const rest = close > 0 ? trimmed.slice(close + 1).trim() : trimmed;
      if (!glob || (rest && !rest.startsWith('#') && !rest.startsWith(';'))) {
        info.malformed.push(line);
        current = undefined;
        return;
      }
      current = { glob, line, properties: [] };
      info.sections.push(current);
      return;
    }
    const separator = trimmed.search(/[=:]/);
    if (separator <= 0) {
      info.malformed.push(line);
      return;
    }
    const key = trimmed.slice(0, separator).trim().toLowerCase();
    const value = stripInlineComment(trimmed.slice(separator + 1));
    if (!key || /\s/.test(key) || !value) {
      info.malformed.push(line);
      return;
    }
    const property: EditorconfigProperty = { key, value, line };
    if (!current) {
      if (key === 'root') {
        const lowered = value.toLowerCase();
        if (lowered === 'true' || lowered === 'false') {
          info.root = lowered === 'true';
        } else {
          // root with a value that is neither true nor false is
          // malformed, never guessed into stopping the walk-up.
          info.malformed.push(line);
        }
      } else {
        info.preamble.push(property);
      }
      return;
    }
    current.properties.push(property);
  });
  return info;
}

// ---------------------------------------------------------------------------
// Glob matching, per the EditorConfig specification:
//   *        any string of characters, except /
//   **       any string of characters
//   ?        any single character, except /
//   [abc]    any single character in the set ([!abc] negates it,
//            ranges like [a-z] work)
//   {s1,s2}  any of the alternatives, nesting allowed
//   {n..m}   any integer between n and m, inclusive
// A pattern containing / is anchored to the .editorconfig's own
// directory; a pattern without / matches the file name at any
// level under that directory.
// ---------------------------------------------------------------------------

function escapeRegExpChar(char: string): string {
  return /[.+^$()|\\*?{}[\]]/.test(char) ? `\\${char}` : char;
}

/** Split brace contents on commas that are not nested or escaped. */
function splitAlternatives(body: string): string[] | undefined {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    const char = body[i];
    if (char === '\\') {
      i += 1;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
    } else if (char === ',' && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  if (parts.length === 0) {
    return undefined;
  }
  parts.push(body.slice(start));
  return parts;
}

function globToRegExpSource(glob: string): string {
  let out = '';
  let i = 0;
  while (i < glob.length) {
    const char = glob[i];
    if (char === '\\' && i + 1 < glob.length) {
      out += escapeRegExpChar(glob[i + 1]);
      i += 2;
    } else if (char === '*') {
      if (glob[i + 1] === '*') {
        // **/ also matches zero directories, so src/**/*.js reaches
        // src/app.js; a bare ** crosses / freely.
        if (glob[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 3;
        } else {
          out += '.*';
          i += 2;
        }
      } else {
        out += '[^/]*';
        i += 1;
      }
    } else if (char === '?') {
      out += '[^/]';
      i += 1;
    } else if (char === '[') {
      let j = i + 1;
      if (glob[j] === '!' || glob[j] === '^') {
        j += 1;
      }
      if (glob[j] === ']') {
        j += 1;
      }
      while (j < glob.length && glob[j] !== ']') {
        j += glob[j] === '\\' ? 2 : 1;
      }
      if (j >= glob.length) {
        out += '\\[';
        i += 1;
      } else {
        let body = glob.slice(i + 1, j);
        const negated = body.startsWith('!') || body.startsWith('^');
        if (negated) {
          body = body.slice(1);
        }
        // Keep ranges (a-z) working; escape what a class cannot hold.
        body = body.replace(/\\(.)/g, '$1').replace(/([\\\]^])/g, '\\$1');
        out += `[${negated ? '^' : ''}${body}]`;
        i = j + 1;
      }
    } else if (char === '{') {
      let depth = 0;
      let j = i;
      for (; j < glob.length; j += 1) {
        if (glob[j] === '\\') {
          j += 1;
        } else if (glob[j] === '{') {
          depth += 1;
        } else if (glob[j] === '}') {
          depth -= 1;
          if (depth === 0) {
            break;
          }
        }
      }
      if (j >= glob.length) {
        out += '\\{';
        i += 1;
        continue;
      }
      const body = glob.slice(i + 1, j);
      const range = /^(-?\d+)\.\.(-?\d+)$/.exec(body.trim());
      if (range) {
        const from = Number(range[1]);
        const to = Number(range[2]);
        const [low, high] = from <= to ? [from, to] : [to, from];
        if (high - low <= 2000) {
          const numbers: string[] = [];
          for (let n = low; n <= high; n += 1) {
            numbers.push(String(n));
          }
          out += `(?:${numbers.join('|')})`;
        } else {
          // A range spanning thousands of integers is not enumerated;
          // any integer matches, which over-matches honestly rather
          // than building a giant expression.
          out += '-?\\d+';
        }
      } else {
        const alternatives = splitAlternatives(body);
        if (!alternatives) {
          // {s1} with no comma is literal braces, not a choice.
          out += `\\{${globToRegExpSource(body)}\\}`;
        } else {
          out += `(?:${alternatives.map(globToRegExpSource).join('|')})`;
        }
      }
      i = j + 1;
    } else {
      out += escapeRegExpChar(char);
      i += 1;
    }
  }
  return out;
}

/**
 * Does one section glob match a file? `relPath` is the file's path
 * relative to the .editorconfig's directory, with / separators; a
 * file outside that directory (relPath starting with ../) never
 * matches, because EditorConfig only applies downward.
 */
export function editorconfigGlobMatches(glob: string, relPath: string): boolean {
  const rel = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!rel || rel === '..' || rel.startsWith('../')) {
    return false;
  }
  const pattern = glob.trim();
  if (!pattern) {
    return false;
  }
  const target = pattern.includes('/')
    ? rel
    : (rel.split('/').at(-1) ?? rel);
  const anchored = pattern.replace(/^\//, '');
  try {
    return new RegExp(`^${globToRegExpSource(anchored)}$`).test(target);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Effective properties across the collected chain.
// ---------------------------------------------------------------------------

export interface EditorconfigSource {
  /** Display label, e.g. ".editorconfig" or "src/.editorconfig". */
  label: string;
  /** Target file's path relative to this file's directory. */
  relPath: string;
  info: EditorconfigInfo;
}

export interface EffectiveProperty {
  key: string;
  /** Value as written; "unset" when a matching section unsets it. */
  value?: string;
  /** Where the winning value came from; absent when never set. */
  sourceLabel?: string;
  sectionGlob?: string;
  line?: number;
  unknown: boolean;
}

/**
 * Apply sources in the order given (callers pass farthest first, so
 * the nearer file wins) and sections in file order (later section
 * wins). A value of "unset" removes the property and is remembered
 * as unset, with its source, so it is spoken as unset rather than
 * silently falling back to a farther file.
 */
export function effectiveProperties(
  sources: EditorconfigSource[],
): EffectiveProperty[] {
  const byKey = new Map<string, EffectiveProperty>();
  for (const source of sources) {
    for (const section of source.info.sections) {
      if (!editorconfigGlobMatches(section.glob, source.relPath)) {
        continue;
      }
      for (const property of section.properties) {
        byKey.set(property.key, {
          key: property.key,
          value: property.value,
          sourceLabel: source.label,
          sectionGlob: section.glob,
          line: property.line,
          unknown: !KNOWN_SET.has(property.key),
        });
      }
    }
  }
  const known = EDITORCONFIG_KNOWN.map(
    (key) =>
      byKey.get(key) ?? { key, unknown: false },
  );
  const unknown = [...byKey.values()]
    .filter((property) => property.unknown)
    .sort((a, b) => a.key.localeCompare(b.key));
  return [...known, ...unknown];
}

// ---------------------------------------------------------------------------
// Spoken formats. English and Hindi (Devanagari); property names and
// values stay as written in both, because that is what the file says.
// ---------------------------------------------------------------------------

function malformedNote(
  sources: { label: string; info: EditorconfigInfo }[],
  language: EditorconfigLanguage,
): string {
  const notes = sources
    .filter((source) => source.info.malformed.length > 0)
    .map((source) => {
      const lines = source.info.malformed.slice(0, 6).join(', ');
      const more =
        source.info.malformed.length > 6
          ? language === 'hi'
            ? ` और ${source.info.malformed.length - 6} और`
            : ` and ${source.info.malformed.length - 6} more`
          : '';
      return language === 'hi'
        ? `चेतावनी: ${source.label} की ${source.info.malformed.length} लाइनें पढ़ी नहीं जा सकीं (लाइन ${lines}${more}); वे लागू नहीं मानी गई हैं।`
        : `Warning: ${source.info.malformed.length} line${source.info.malformed.length === 1 ? '' : 's'} in ${source.label} could not be read (line${source.info.malformed.length === 1 ? '' : 's'} ${lines}${more}); they were not applied.`;
    });
  return notes.length ? ` ${notes.join(' ')}` : '';
}

function propertySummary(
  properties: EditorconfigProperty[],
  language: EditorconfigLanguage,
): string {
  if (properties.length === 0) {
    return language === 'hi' ? 'कोई property नहीं' : 'no properties';
  }
  const shown = properties
    .slice(0, EDITORCONFIG_PROPERTY_CAP)
    .map(
      (property) =>
        `${property.key} = ${property.value}${
          KNOWN_SET.has(property.key)
            ? ''
            : language === 'hi'
              ? ' (अज्ञात property)'
              : ' (unknown property)'
        }`,
    )
    .join(', ');
  const rest = properties.length - EDITORCONFIG_PROPERTY_CAP;
  if (rest <= 0) {
    return shown;
  }
  return language === 'hi'
    ? `${shown}, और ${rest} और`
    : `${shown}, and ${rest} more`;
}

export function formatEditorconfigExplain(
  label: string,
  info: EditorconfigInfo,
  language: EditorconfigLanguage = 'en',
  chainCount = 1,
): string {
  const warning = malformedNote([{ label, info }], language);
  if (language === 'hi') {
    const root =
      info.root === undefined
        ? 'root सेट नहीं है, इसलिए ऊपर की .editorconfig फ़ाइलें भी लागू हो सकती हैं'
        : info.root
          ? 'root = true है, इसलिए इससे ऊपर की .editorconfig फ़ाइलें नहीं पढ़ी जातीं'
          : 'root = false है, इसलिए ऊपर की .editorconfig फ़ाइलें भी लागू हो सकती हैं';
    const chain =
      chainCount > 1
        ? ` इस फ़ाइल पर कुल ${chainCount} .editorconfig फ़ाइलें लागू होती हैं; यह सबसे नज़दीकी है।`
        : '';
    if (info.sections.length === 0) {
      return `${label}: ${root}। कोई section नहीं है, इसलिए कोई formatting नियम तय नहीं है।${chain}${warning} यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।`;
    }
    const shown = info.sections
      .slice(0, EDITORCONFIG_SECTION_CAP)
      .map(
        (section) =>
          `[${section.glob}] में ${propertySummary(section.properties, language)}`,
      )
      .join('; ');
    const rest = info.sections.length - EDITORCONFIG_SECTION_CAP;
    const more = rest > 0 ? `; और ${rest} section और हैं` : '';
    const preamble = info.preamble.length
      ? ` Section से पहले ${propertySummary(info.preamble, language)} है, जो किसी फ़ाइल पर लागू नहीं होता।`
      : '';
    return `${label}: ${root}। ${info.sections.length} section हैं: ${shown}${more}।${preamble}${chain}${warning} यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।`;
  }
  const root =
    info.root === undefined
      ? 'root is not set, so .editorconfig files above it can also apply'
      : info.root
        ? 'root = true, so no .editorconfig above it is read'
        : 'root = false, so .editorconfig files above it can also apply';
  const chain =
    chainCount > 1
      ? ` ${chainCount} .editorconfig files apply to this file in total; this is the nearest.`
      : '';
  if (info.sections.length === 0) {
    return `${label}: ${root}. It has no sections, so it sets no formatting rules.${chain}${warning} Read-only; nothing was changed.`;
  }
  const shown = info.sections
    .slice(0, EDITORCONFIG_SECTION_CAP)
    .map(
      (section) =>
        `[${section.glob}] sets ${propertySummary(section.properties, language)}`,
    )
    .join('; ');
  const rest = info.sections.length - EDITORCONFIG_SECTION_CAP;
  const more = rest > 0 ? `; and ${rest} more section${rest === 1 ? '' : 's'}` : '';
  const preamble = info.preamble.length
    ? ` Before the sections it sets ${propertySummary(info.preamble, language)}, which applies to no file.`
    : '';
  return `${label}: ${root}. It has ${info.sections.length} section${info.sections.length === 1 ? '' : 's'}: ${shown}${more}.${preamble}${chain}${warning} Read-only; nothing was changed.`;
}

function spokenValue(
  property: EffectiveProperty,
  all: EffectiveProperty[],
  language: EditorconfigLanguage,
): string {
  const value = property.value ?? '';
  if (property.key === 'indent_size' && value.toLowerCase() === 'tab') {
    const tabWidth = all.find((entry) => entry.key === 'tab_width');
    if (tabWidth?.value && tabWidth.value.toLowerCase() !== 'unset') {
      return language === 'hi'
        ? `tab (यानी tab_width, जो ${tabWidth.value} है)`
        : `tab, meaning use tab_width, which is ${tabWidth.value}`;
    }
    return language === 'hi'
      ? 'tab (यानी tab_width, जो सेट नहीं है)'
      : 'tab, meaning use tab_width, which is unset';
  }
  return value;
}

function spokenProperty(
  property: EffectiveProperty,
  all: EffectiveProperty[],
  language: EditorconfigLanguage,
): string {
  const unknown = property.unknown
    ? language === 'hi'
      ? ' (अज्ञात property)'
      : ' (unknown property)'
    : '';
  if (!property.value) {
    return language === 'hi'
      ? `${property.key}${unknown} सेट नहीं है`
      : `${property.key}${unknown} is unset`;
  }
  const from =
    property.sourceLabel && property.sectionGlob
      ? language === 'hi'
        ? ` (${property.sourceLabel} के [${property.sectionGlob}] section से)`
        : ` (from [${property.sectionGlob}] in ${property.sourceLabel})`
      : '';
  if (property.value.toLowerCase() === 'unset') {
    return language === 'hi'
      ? `${property.key}${unknown} unset है${from}`
      : `${property.key}${unknown} is unset${from}`;
  }
  return `${property.key}${unknown} = ${spokenValue(property, all, language)}${from}`;
}

export function formatEditorconfigRules(
  targetLabel: string,
  sources: EditorconfigSource[],
  language: EditorconfigLanguage = 'en',
): string {
  const warning = malformedNote(sources, language);
  if (sources.length === 0) {
    return language === 'hi'
      ? `${targetLabel} के लिए कोई .editorconfig नहीं मिली, इसलिए EditorConfig से कोई formatting नियम तय नहीं है। यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।`
      : `No .editorconfig found for ${targetLabel}, so EditorConfig sets no formatting rules for it. Read-only; nothing was changed.`;
  }
  const effective = effectiveProperties(sources);
  const known = effective.filter((property) => !property.unknown);
  const unknown = effective.filter((property) => property.unknown);
  const unknownShown = unknown
    .slice(0, EDITORCONFIG_UNKNOWN_CAP)
    .map((property) => spokenProperty(property, effective, language))
    .join('; ');
  const unknownRest = unknown.length - EDITORCONFIG_UNKNOWN_CAP;
  if (language === 'hi') {
    const unknownText = unknown.length
      ? ` अज्ञात properties: ${unknownShown}${unknownRest > 0 ? `; और ${unknownRest} और` : ''}।`
      : '';
    return `${targetLabel} पर लागू formatting नियम: ${known
      .map((property) => spokenProperty(property, effective, language))
      .join('; ')}।${unknownText}${warning} यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।`;
  }
  const unknownText = unknown.length
    ? ` Unknown properties: ${unknownShown}${unknownRest > 0 ? `; and ${unknownRest} more` : ''}.`
    : '';
  return `Formatting rules for ${targetLabel}: ${known
    .map((property) => spokenProperty(property, effective, language))
    .join('; ')}.${unknownText}${warning} Read-only; nothing was changed.`;
}

export function formatEditorconfigIndent(
  targetLabel: string,
  sources: EditorconfigSource[],
  language: EditorconfigLanguage = 'en',
): string {
  const warning = malformedNote(sources, language);
  if (sources.length === 0) {
    return language === 'hi'
      ? `कोई .editorconfig नहीं मिली, इसलिए इस project का indent EditorConfig में तय नहीं है। यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।`
      : `No .editorconfig found, so this project's indent is not set by EditorConfig. Read-only; nothing was changed.`;
  }
  const effective = effectiveProperties(sources);
  const indent = effective.filter((property) =>
    ['indent_style', 'indent_size', 'tab_width'].includes(property.key),
  );
  if (language === 'hi') {
    return `${targetLabel} के लिए indent: ${indent
      .map((property) => spokenProperty(property, effective, language))
      .join('; ')}।${warning} यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।`;
  }
  return `Indent for ${targetLabel}: ${indent
    .map((property) => spokenProperty(property, effective, language))
    .join('; ')}.${warning} Read-only; nothing was changed.`;
}

export function formatEditorconfigNoFile(
  openName: string | undefined,
  language: EditorconfigLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `${openName} के पास या workspace root तक ऊपर कोई .editorconfig नहीं मिली। यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।`
      : 'कोई फ़ाइल खुली नहीं है और workspace में कोई .editorconfig नहीं मिली। यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।';
  }
  return openName
    ? `No .editorconfig found beside ${openName} or walking up to the workspace root. Read-only; nothing was changed.`
    : 'No file is open and no .editorconfig was found in the workspace. Read-only; nothing was changed.';
}

export function formatEditorconfigTooLarge(
  label: string,
  language: EditorconfigLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} एक megabyte से बड़ी है, इसलिए उसे आधा पढ़ने के बजाय छोड़ दिया गया। यह केवल पढ़ने के लिए है; कुछ बदला नहीं गया।`
    : `${label} is over one megabyte, so it was refused rather than half-read. Read-only; nothing was changed.`;
}
