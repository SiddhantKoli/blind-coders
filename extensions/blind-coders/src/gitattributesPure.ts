/**
 * .gitattributes reader — pure TypeScript, no VS Code dependency.
 *
 * Read-only and offline: git is never run. This is pattern
 * matching over the .gitattributes files the handler collected,
 * following gitattributes(5):
 *  - a deeper .gitattributes wins over a shallower one per
 *    attribute, and a later line wins within a file;
 *  - $GIT_DIR/info/attributes has the HIGHEST precedence and
 *    overrides the in-tree files (global/system files are not
 *    read, and answers say so);
 *  - patterns match like gitignore, except negation (`!pattern`)
 *    is forbidden and a pattern matching a directory does not
 *    recursively apply to the paths inside it;
 *  - an attribute can be set (`text`), unset (`-text`), given a
 *    value (`eol=lf`), or reset to unspecified (`!text`) — three
 *    different states, spoken as such;
 *  - `binary` is a macro for `-diff -merge -text`, and custom
 *    macros (`[attr]name ...`) may only be defined in top-level
 *    files (the root .gitattributes or info/attributes).
 *
 * Hindi answers are spoken in Devanagari.
 */

import { globToRegex } from './gitignorePure';

export type GitattributesLanguage = 'en' | 'hi';

export type AttrState = 'set' | 'unset' | 'value' | 'unspecified';

export interface AttrAssignment {
  name: string;
  state: AttrState;
  value?: string;
}

export interface GitattributesRule {
  /** The pattern exactly as written. */
  pattern: string;
  /** Pattern body: no leading `/`, no trailing `/`. */
  body: string;
  anchored: boolean;
  dirOnly: boolean;
  attrs: AttrAssignment[];
  /** Where the rule came from, e.g. ".gitattributes". */
  source: string;
  line: number;
  /** Directory the source file sits in ("" for the root). */
  base: string;
}

export interface MacroDef {
  name: string;
  attrs: AttrAssignment[];
  source: string;
  line: number;
}

export type WarningKind =
  | 'negation'
  | 'noAttributes'
  | 'badAttribute'
  | 'macroInSubdir'
  | 'macroConstituent';

export interface GitattributesWarning {
  kind: WarningKind;
  source: string;
  line: number;
  detail?: string;
}

export interface ParsedGitattributes {
  rules: GitattributesRule[];
  macros: MacroDef[];
  warnings: GitattributesWarning[];
}

/** One collected file, in low-to-high precedence order. */
export interface GitattributesSource {
  label: string;
  base: string;
  /** Root .gitattributes or .git/info/attributes: macros allowed. */
  topLevel: boolean;
  info: ParsedGitattributes;
}

const ATTR_NAME = /^[-_a-zA-Z0-9]+$/;

function parseAssignment(token: string): AttrAssignment | undefined {
  let state: AttrState = 'set';
  let rest = token;
  if (rest.startsWith('-')) {
    state = 'unset';
    rest = rest.slice(1);
  } else if (rest.startsWith('!')) {
    state = 'unspecified';
    rest = rest.slice(1);
  }
  const eq = rest.indexOf('=');
  if (eq >= 0) {
    if (state !== 'set') {
      return undefined;
    }
    const name = rest.slice(0, eq);
    const value = rest.slice(eq + 1);
    if (!ATTR_NAME.test(name) || name.startsWith('-') || !value) {
      return undefined;
    }
    return { name, state: 'value', value };
  }
  if (!ATTR_NAME.test(rest) || rest.startsWith('-')) {
    return undefined;
  }
  return { name: rest, state };
}

/**
 * Parse one .gitattributes file's text. Malformed lines are
 * warned about by number and skipped, never guessed at.
 */
export function parseGitattributes(
  text: string,
  source: string,
  base: string,
  topLevel: boolean,
): ParsedGitattributes {
  const rules: GitattributesRule[] = [];
  const macros: MacroDef[] = [];
  const warnings: GitattributesWarning[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    const raw = lines[i].replace(/\s+$/, '');
    if (!raw.trim() || raw.startsWith('#')) {
      continue;
    }
    const tokens = raw.trim().split(/\s+/);
    const pattern = tokens[0];
    const attrTokens = tokens.slice(1);

    const macroMatch = /^\[attr\]([-_a-zA-Z0-9]+)$/.exec(pattern);
    if (macroMatch) {
      if (!topLevel) {
        warnings.push({ kind: 'macroInSubdir', source, line, detail: macroMatch[1] });
        continue;
      }
      const attrs: AttrAssignment[] = [];
      for (const token of attrTokens) {
        const parsed = parseAssignment(token);
        // Macro constituents may only be set or unset.
        if (!parsed || (parsed.state !== 'set' && parsed.state !== 'unset')) {
          warnings.push({ kind: 'macroConstituent', source, line, detail: token });
          continue;
        }
        attrs.push(parsed);
      }
      if (attrs.length === 0) {
        warnings.push({ kind: 'noAttributes', source, line, detail: pattern });
        continue;
      }
      macros.push({ name: macroMatch[1], attrs, source, line });
      continue;
    }

    if (pattern.startsWith('!')) {
      // Negation is forbidden in .gitattributes (unlike gitignore).
      warnings.push({ kind: 'negation', source, line, detail: pattern });
      continue;
    }
    if (attrTokens.length === 0) {
      warnings.push({ kind: 'noAttributes', source, line, detail: pattern });
      continue;
    }
    const attrs: AttrAssignment[] = [];
    for (const token of attrTokens) {
      const parsed = parseAssignment(token);
      if (!parsed) {
        warnings.push({ kind: 'badAttribute', source, line, detail: token });
        continue;
      }
      attrs.push(parsed);
    }
    if (attrs.length === 0) {
      continue;
    }
    let body = pattern;
    const dirOnly = body.endsWith('/');
    if (dirOnly) {
      body = body.slice(0, -1);
    }
    let anchored = false;
    if (body.startsWith('/')) {
      anchored = true;
      body = body.slice(1);
    } else if (body.includes('/')) {
      anchored = true;
    }
    if (!body) {
      warnings.push({ kind: 'noAttributes', source, line, detail: pattern });
      continue;
    }
    rules.push({
      pattern,
      body,
      anchored,
      dirOnly,
      attrs,
      source,
      line,
      base,
    });
  }
  return { rules, macros, warnings };
}

/** Does this rule's pattern match `relPath` (root-relative)? */
export function ruleMatchesPath(
  rule: GitattributesRule,
  relPath: string,
): boolean {
  let rel = relPath;
  if (rule.base) {
    if (!rel.startsWith(rule.base + '/')) {
      return false;
    }
    rel = rel.slice(rule.base.length + 1);
  }
  if (rule.dirOnly) {
    // A trailing-slash pattern matches a directory, and directory
    // matches never apply to the files inside — so it can never
    // match a file path.
    return false;
  }
  const regex = globToRegex(rule.body);
  if (rule.anchored) {
    return regex.test(rel);
  }
  return regex.test(rel.split('/').pop() ?? rel);
}

/** Would this rule match a parent directory of `relPath`? */
function ruleMatchesParentDir(
  rule: GitattributesRule,
  relPath: string,
): boolean {
  let rel = relPath;
  if (rule.base) {
    if (!rel.startsWith(rule.base + '/')) {
      return false;
    }
    rel = rel.slice(rule.base.length + 1);
  }
  const segments = rel.split('/');
  if (segments.length < 2) {
    return false;
  }
  const regex = globToRegex(rule.body);
  if (rule.anchored) {
    for (let end = 1; end < segments.length; end++) {
      if (regex.test(segments.slice(0, end).join('/'))) {
        return true;
      }
    }
    return false;
  }
  return segments.slice(0, -1).some((segment) => regex.test(segment));
}

export interface EffectiveAttr {
  name: string;
  state: AttrState;
  value?: string;
  source: string;
  pattern: string;
  line: number;
  /** Set through a macro, e.g. "binary". */
  viaMacro?: string;
}

export interface EffectiveResult {
  attrs: EffectiveAttr[];
  matchedRules: number;
  /** Rules matching a parent directory: named, never applied. */
  directoryRules: GitattributesRule[];
}

const BUILTIN_BINARY: MacroDef = {
  name: 'binary',
  attrs: [
    { name: 'diff', state: 'unset' },
    { name: 'merge', state: 'unset' },
    { name: 'text', state: 'unset' },
  ],
  source: '',
  line: 0,
};

function macroRegistry(
  sources: GitattributesSource[],
): Map<string, MacroDef> {
  const registry = new Map<string, MacroDef>();
  registry.set('binary', BUILTIN_BINARY);
  for (const source of sources) {
    for (const macro of source.info.macros) {
      registry.set(macro.name, macro);
    }
  }
  return registry;
}

/**
 * Effective attributes for a root-relative path. Sources are in
 * low-to-high precedence order (root .gitattributes first,
 * deeper files next, .git/info/attributes last); within a file
 * the later line wins, and within a line the later assignment
 * wins. A set macro expands in place, so an explicit attribute
 * after it on the same line overrides the expansion.
 */
export function effectiveAttributes(
  sources: GitattributesSource[],
  relPath: string,
): EffectiveResult {
  const macros = macroRegistry(sources);
  const effective = new Map<string, EffectiveAttr>();
  const directoryRules: GitattributesRule[] = [];
  let matchedRules = 0;

  const apply = (
    assignment: AttrAssignment,
    rule: GitattributesRule,
    viaMacro: string | undefined,
    depth: number,
  ): void => {
    effective.set(assignment.name, {
      name: assignment.name,
      state: assignment.state,
      value: assignment.value,
      source: rule.source,
      pattern: rule.pattern,
      line: rule.line,
      viaMacro,
    });
    const macro = macros.get(assignment.name);
    if (macro && assignment.state === 'set' && depth < 4) {
      for (const constituent of macro.attrs) {
        apply(constituent, rule, assignment.name, depth + 1);
      }
    }
  };

  for (const source of sources) {
    for (const rule of source.info.rules) {
      if (ruleMatchesPath(rule, relPath)) {
        matchedRules += 1;
        for (const assignment of rule.attrs) {
          apply(assignment, rule, undefined, 0);
        }
      } else if (ruleMatchesParentDir(rule, relPath)) {
        directoryRules.push(rule);
      }
    }
  }
  return {
    attrs: [...effective.values()],
    matchedRules,
    directoryRules,
  };
}

// --- Spoken descriptions --------------------------------------------------

const KNOWN_ORDER = [
  'text',
  'binary',
  'eol',
  'working-tree-encoding',
  'diff',
  'merge',
  'filter',
  'export-subst',
  'export-ignore',
  'linguist-language',
  'linguist-generated',
  'linguist-vendored',
  'linguist-documentation',
  'linguist-detectable',
  'delta',
  'ident',
];

const KNOWN = new Set([...KNOWN_ORDER, 'crlf', 'whitespace', 'encoding']);

function describeAttr(
  attr: EffectiveAttr,
  language: GitattributesLanguage,
): string {
  const hi = language === 'hi';
  const { name, state, value } = attr;
  if (state === 'unspecified') {
    return hi
      ? `${name} unspecified है (!${name} से reset), इसलिए git अपना default इस्तेमाल करेगा`
      : `${name} is unspecified (reset with !${name}), so git falls back to its own default`;
  }
  switch (name) {
    case 'text':
      if (state === 'value' && value === 'auto') {
        return hi
          ? 'text auto है, git खुद तय करेगा कि यह text file है या नहीं और line endings normalize करेगा'
          : 'text is auto, so git decides itself whether this is a text file and normalizes line endings';
      }
      return state === 'set'
        ? hi
          ? 'text set है, यह text file है और git line endings normalize करेगा'
          : 'text is set, so this is a text file and git normalizes line endings'
        : hi
          ? 'text unset है, git line endings बिल्कुल नहीं बदलेगा'
          : 'text is unset, so git will not convert line endings at all';
    case 'binary':
      return state === 'set'
        ? hi
          ? 'binary set है, जो एक macro है: -diff -merge -text'
          : 'binary is set, which is a macro for -diff -merge -text'
        : hi
          ? `binary ${state === 'unset' ? 'unset' : `= ${value}`} है, और macro सिर्फ set होने पर फैलता है`
          : `binary is ${state === 'unset' ? 'unset' : `set to ${value}`}, and a macro only expands when set`;
    case 'eol':
      return state === 'value'
        ? hi
          ? `eol ${value} है, checkout पर line endings ${value === 'lf' ? 'LF' : value === 'crlf' ? 'CRLF' : value} रहेंगी`
          : `eol is ${value}, so line endings stay ${value === 'lf' ? 'LF' : value === 'crlf' ? 'CRLF' : value} on checkout`
        : hi
          ? `eol ${state} है`
          : `eol is ${state}`;
    case 'working-tree-encoding':
      return state === 'value'
        ? hi
          ? `working-tree-encoding ${value} है, git file को ${value} में बदलकर रखेगा और repo में UTF-8 रहेगा`
          : `working-tree-encoding is ${value}, so git converts the file to ${value} in the working tree and keeps UTF-8 in the repo`
        : hi
          ? `working-tree-encoding ${state} है`
          : `working-tree-encoding is ${state}`;
    case 'diff':
      if (state === 'value') {
        return value === 'lfs'
          ? hi
            ? 'diff driver lfs है (Git LFS)'
            : 'the diff driver is lfs (Git LFS)'
          : hi
            ? `diff driver ${value} है`
            : `the diff driver is ${value}`;
      }
      return state === 'set'
        ? hi
          ? 'diff set है, git textual diff दिखाएगा'
          : 'diff is set, so git shows a textual diff'
        : hi
          ? 'diff unset है, git इसे binary मानेगा और textual diff नहीं दिखाएगा'
          : 'diff is unset, so git treats it as binary and shows no textual diff';
    case 'merge':
      if (state === 'value') {
        return value === 'lfs'
          ? hi
            ? 'merge driver lfs है (Git LFS)'
            : 'the merge driver is lfs (Git LFS)'
          : hi
            ? `merge driver ${value} है`
            : `the merge driver is ${value}`;
      }
      return state === 'set'
        ? hi
          ? 'merge set है, git सामान्य three-way merge करेगा'
          : 'merge is set, so git does a normal three-way merge'
        : hi
          ? 'merge unset है, merge के समय working tree वाली copy ही रहेगी'
          : 'merge is unset, so the working tree copy is kept as-is during a merge';
    case 'filter':
      if (state === 'value') {
        return value === 'lfs'
          ? hi
            ? 'filter lfs है, यानी यह file Git LFS में जाएगी'
            : 'the filter is lfs, so this file goes through Git LFS'
          : hi
            ? `filter driver ${value} है`
            : `the filter driver is ${value}`;
      }
      return hi ? `filter ${state} है` : `filter is ${state}`;
    case 'export-subst':
      return state === 'set'
        ? hi
          ? 'export-subst set है, git archive में $Format$ placeholders फैलेंगे'
          : 'export-subst is set, so $Format$ placeholders expand in git archive'
        : hi
          ? 'export-subst unset है'
          : 'export-subst is unset';
    case 'export-ignore':
      return state === 'set'
        ? hi
          ? 'export-ignore set है, यह file git archive से बाहर रहेगी'
          : 'export-ignore is set, so this file is left out of git archive'
        : hi
          ? 'export-ignore unset है'
          : 'export-ignore is unset';
    case 'linguist-language':
      return state === 'value'
        ? hi
          ? `linguist-language ${value} है, GitHub इसे ${value} गिनेगा`
          : `linguist-language is ${value}, so GitHub counts it as ${value}`
        : hi
          ? `linguist-language ${state} है`
          : `linguist-language is ${state}`;
    case 'linguist-generated':
    case 'linguist-vendored':
    case 'linguist-documentation':
      return state === 'set'
        ? hi
          ? `${name} set है, GitHub इसे language statistics से बाहर रखेगा`
          : `${name} is set, so GitHub leaves it out of language statistics`
        : hi
          ? `${name} unset है`
          : `${name} is unset`;
    default:
      if (!KNOWN.has(name)) {
        return state === 'value'
          ? hi
            ? `${name} नाम का custom attribute ${value} है`
            : `a custom attribute ${name} is ${value}`
          : hi
            ? `${name} नाम का custom attribute ${state === 'set' ? 'set' : 'unset'} है`
            : `a custom attribute ${name} is ${state}`;
      }
      return state === 'value'
        ? hi
          ? `${name} ${value} है`
          : `${name} is ${value}`
        : hi
          ? `${name} ${state === 'set' ? 'set' : 'unset'} है`
          : `${name} is ${state}`;
  }
}

function sortAttrs(attrs: EffectiveAttr[]): EffectiveAttr[] {
  return [...attrs].sort((a, b) => {
    const ai = KNOWN_ORDER.indexOf(a.name);
    const bi = KNOWN_ORDER.indexOf(b.name);
    if (ai >= 0 && bi >= 0) {
      return ai - bi;
    }
    if (ai >= 0) {
      return -1;
    }
    if (bi >= 0) {
      return 1;
    }
    return a.name.localeCompare(b.name);
  });
}

function warningText(
  warning: GitattributesWarning,
  language: GitattributesLanguage,
): string {
  const hi = language === 'hi';
  const where = hi
    ? `${warning.source} की line ${warning.line}`
    : `${warning.source} line ${warning.line}`;
  switch (warning.kind) {
    case 'negation':
      return hi
        ? `${where} पर pattern "${warning.detail}" है, लेकिन .gitattributes में negation (!) allowed नहीं है, इसलिए मैंने वह line लागू नहीं की`
        : `${where} has pattern "${warning.detail}", but negation is not allowed in .gitattributes, so I did not apply that line`;
    case 'noAttributes':
      return hi
        ? `${where} पर "${warning.detail}" के साथ कोई attribute नहीं है, इसलिए वह line कुछ नहीं करती`
        : `${where} gives "${warning.detail}" no attributes, so that line does nothing`;
    case 'badAttribute':
      return hi
        ? `${where} पर "${warning.detail}" सही attribute नहीं है, इसलिए उसे छोड़ दिया`
        : `${where} has "${warning.detail}", which is not a valid attribute, so I skipped it`;
    case 'macroInSubdir':
      return hi
        ? `${where} पर macro "${warning.detail}" define किया गया है, लेकिन custom macro सिर्फ top-level file में define हो सकता है, इसलिए git उसे ignore करेगा`
        : `${where} defines the macro "${warning.detail}", but a custom macro can only be defined in a top-level file, so git will ignore it`;
    case 'macroConstituent':
      return hi
        ? `${where} पर macro में "${warning.detail}" है, लेकिन macro के अंदर attribute सिर्फ set या unset हो सकता है, इसलिए उसे छोड़ दिया`
        : `${where} puts "${warning.detail}" in a macro, but a macro constituent can only be set or unset, so I skipped it`;
  }
}

function warningsSuffix(
  sources: GitattributesSource[],
  language: GitattributesLanguage,
): string {
  const warnings = sources.flatMap((source) => source.info.warnings);
  if (warnings.length === 0) {
    return '';
  }
  const shown = warnings.slice(0, 3).map((w) => warningText(w, language));
  const more = warnings.length - shown.length;
  const moreText =
    more > 0
      ? language === 'hi'
        ? `, और ${more} और warnings`
        : `, and ${more} more warnings`
      : '';
  return language === 'hi'
    ? ` Warning: ${shown.join('; ')}${moreText}।`
    : ` Warning: ${shown.join('; ')}${moreText}.`;
}

function readOnlySuffix(language: GitattributesLanguage): string {
  return language === 'hi'
    ? ' मैंने git नहीं चलाया; यह read-only pattern matching है, और global या system gitattributes files नहीं पढ़ी गईं।'
    : ' I did not run git; this is read-only pattern matching, and global or system gitattributes files were not read.';
}

function sourceList(
  sources: GitattributesSource[],
  language: GitattributesLanguage,
): string {
  const labels = sources.map((source) => source.label);
  if (labels.length === 1) {
    return labels[0];
  }
  const joined = labels.join(', ');
  return language === 'hi'
    ? `${labels.length} files (${joined})`
    : `${labels.length} files (${joined})`;
}

export function formatFileAttributes(
  relPath: string,
  sources: GitattributesSource[],
  language: GitattributesLanguage = 'en',
): string {
  const hi = language === 'hi';
  const result = effectiveAttributes(sources, relPath);
  const warnings = warningsSuffix(sources, language);
  const dirNote =
    result.directoryRules.length > 0
      ? (() => {
          const rule = result.directoryRules[0];
          return hi
            ? ` Pattern "${rule.pattern}" (${rule.source} line ${rule.line}) इसकी parent directory से match करता है, लेकिन .gitattributes में directory से match करने वाला pattern अंदर की files पर लागू नहीं होता।`
            : ` Pattern "${rule.pattern}" (${rule.source} line ${rule.line}) matches a parent directory, but in .gitattributes a directory match does not apply to the files inside it.`;
        })()
      : '';
  if (result.attrs.length === 0) {
    return (
      (hi
        ? `${relPath} पर कोई attribute लागू नहीं होता। ${sourceList(sources, language)} में कोई pattern इससे match नहीं करता, इसलिए सारे attributes unspecified हैं और git खुद तय करेगा कि यह text है या binary।`
        : `No attributes apply to ${relPath}. No pattern in ${sourceList(sources, language)} matches it, so every attribute is unspecified and git will guess for itself whether it is text or binary.`) +
      dirNote +
      warnings +
      readOnlySuffix(language)
    );
  }
  const sorted = sortAttrs(result.attrs);
  const shown = sorted.slice(0, 12);
  const parts = shown.map((attr) => {
    const via = attr.viaMacro
      ? hi
        ? `, ${attr.viaMacro} macro से`
        : `, through the ${attr.viaMacro} macro`
      : '';
    const where = hi
      ? `pattern "${attr.pattern}", ${attr.source} line ${attr.line}${via}`
      : `pattern "${attr.pattern}" in ${attr.source} line ${attr.line}${via}`;
    return `${describeAttr(attr, language)} (${where})`;
  });
  const more = sorted.length - shown.length;
  const moreText =
    more > 0
      ? hi
        ? `, और ${more} और attributes`
        : `, and ${more} more attributes`
      : '';
  return (
    (hi
      ? `Git ${relPath} को ऐसे treat करता है, ${sourceList(sources, language)} के हिसाब से: ${parts.join('; ')}${moreText}।`
      : `Git treats ${relPath} like this, from ${sourceList(sources, language)}: ${parts.join('; ')}${moreText}.`) +
    dirNote +
    warnings +
    readOnlySuffix(language)
  );
}

export function formatExplainGitattributes(
  sources: GitattributesSource[],
  language: GitattributesLanguage = 'en',
): string {
  const hi = language === 'hi';
  const rules = sources.flatMap((source) => source.info.rules);
  const macros = sources.flatMap((source) => source.info.macros);
  const patterns: string[] = [];
  for (const rule of rules) {
    if (!patterns.includes(rule.pattern)) {
      patterns.push(rule.pattern);
    }
  }
  const kinds: string[] = [];
  for (const rule of rules) {
    for (const attr of rule.attrs) {
      if (!kinds.includes(attr.name)) {
        kinds.push(attr.name);
      }
    }
  }
  const lfs = lfsPatterns(sources);
  const shownPatterns = patterns.slice(0, 8).join(', ');
  const morePatterns = patterns.length - Math.min(patterns.length, 8);
  const shownKinds = kinds.slice(0, 10).join(', ');
  const moreKinds = kinds.length - Math.min(kinds.length, 10);
  const parts: string[] = [];
  parts.push(
    hi
      ? `${sourceList(sources, language)} में कुल ${rules.length} ${rules.length === 1 ? 'rule है' : 'rules हैं'}`
      : `${sourceList(sources, language)} ${sources.length === 1 ? 'has' : 'have'} ${rules.length} ${rules.length === 1 ? 'rule' : 'rules'} in total`,
  );
  if (patterns.length > 0) {
    parts.push(
      hi
        ? `patterns हैं: ${shownPatterns}${morePatterns > 0 ? `, और ${morePatterns} और` : ''}`
        : `patterns: ${shownPatterns}${morePatterns > 0 ? `, and ${morePatterns} more` : ''}`,
    );
  }
  if (kinds.length > 0) {
    parts.push(
      hi
        ? `इस्तेमाल हुए attributes: ${shownKinds}${moreKinds > 0 ? `, और ${moreKinds} और` : ''}`
        : `attributes used: ${shownKinds}${moreKinds > 0 ? `, and ${moreKinds} more` : ''}`,
    );
  }
  if (lfs.length > 0) {
    parts.push(
      hi
        ? `Git LFS patterns: ${lfs.slice(0, 8).map((r) => r.pattern).join(', ')}`
        : `Git LFS patterns: ${lfs.slice(0, 8).map((r) => r.pattern).join(', ')}`,
    );
  }
  if (macros.length > 0) {
    parts.push(
      hi
        ? `custom macros: ${macros.map((m) => m.name).join(', ')}`
        : `custom macros defined: ${macros.map((m) => m.name).join(', ')}`,
    );
  }
  const dirOnly = rules.filter((rule) => rule.dirOnly).length;
  if (dirOnly > 0) {
    parts.push(
      hi
        ? `${dirOnly} pattern directory पर खत्म होता है, जो अंदर की files पर लागू नहीं होगा`
        : `${dirOnly} ${dirOnly === 1 ? 'pattern ends' : 'patterns end'} in a slash, which will not apply to files inside that directory`,
    );
  }
  return (
    parts.join('; ') +
    '.' +
    warningsSuffix(sources, language) +
    readOnlySuffix(language)
  );
}

/** Rules assigning filter=lfs, de-duplicated by pattern and source. */
export function lfsPatterns(
  sources: GitattributesSource[],
): GitattributesRule[] {
  const seen = new Set<string>();
  const found: GitattributesRule[] = [];
  for (const source of sources) {
    for (const rule of source.info.rules) {
      const isLfs = rule.attrs.some(
        (attr) =>
          attr.name === 'filter' &&
          attr.state === 'value' &&
          attr.value === 'lfs',
      );
      const key = `${rule.source}:${rule.pattern}`;
      if (isLfs && !seen.has(key)) {
        seen.add(key);
        found.push(rule);
      }
    }
  }
  return found;
}

export function formatLfsPatterns(
  sources: GitattributesSource[],
  language: GitattributesLanguage = 'en',
): string {
  const hi = language === 'hi';
  const lfs = lfsPatterns(sources);
  // diff=lfs / merge=lfs without filter=lfs is half an LFS setup.
  const half = sources
    .flatMap((source) => source.info.rules)
    .filter(
      (rule) =>
        rule.attrs.some(
          (attr) =>
            (attr.name === 'diff' || attr.name === 'merge') &&
            attr.state === 'value' &&
            attr.value === 'lfs',
        ) &&
        !rule.attrs.some(
          (attr) =>
            attr.name === 'filter' &&
            attr.state === 'value' &&
            attr.value === 'lfs',
        ),
    );
  const halfNote =
    half.length > 0
      ? hi
        ? ` ${half.length} pattern में diff या merge lfs है लेकिन filter lfs नहीं है, जो अधूरा LFS setup लगता है।`
        : ` ${half.length} ${half.length === 1 ? 'pattern has' : 'patterns have'} diff or merge set to lfs without filter=lfs, which looks like a half-finished LFS setup.`
      : '';
  if (lfs.length === 0) {
    return (
      (hi
        ? `कोई भी file Git LFS इस्तेमाल नहीं करती। ${sourceList(sources, language)} में किसी pattern पर filter=lfs नहीं है।`
        : `No files use Git LFS. No pattern in ${sourceList(sources, language)} sets filter=lfs.`) +
      halfNote +
      warningsSuffix(sources, language) +
      readOnlySuffix(language)
    );
  }
  const shown = lfs
    .slice(0, 8)
    .map((rule) =>
      hi
        ? `"${rule.pattern}" (${rule.source} line ${rule.line})`
        : `"${rule.pattern}" (${rule.source} line ${rule.line})`,
    )
    .join(', ');
  const more = lfs.length - Math.min(lfs.length, 8);
  return (
    (hi
      ? `ये patterns Git LFS इस्तेमाल करते हैं, यानी इनसे match होने वाली files LFS में जाएंगी: ${shown}${more > 0 ? `, और ${more} और` : ''}।`
      : `These patterns use Git LFS, so files matching them go through LFS: ${shown}${more > 0 ? `, and ${more} more` : ''}.`) +
    halfNote +
    warningsSuffix(sources, language) +
    readOnlySuffix(language)
  );
}

export function formatNoGitattributes(
  language: GitattributesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'मुझे कोई .gitattributes file नहीं मिली, न ही .git/info/attributes, इसलिए git हर file के लिए खुद तय करता है कि वह text है या binary, और कोई file Git LFS में नहीं है।'
    : 'I found no .gitattributes file and no .git/info/attributes, so git guesses for itself whether each file is text or binary, and nothing is in Git LFS.';
}

export function formatGitattributesNoFile(
  language: GitattributesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है। एक file खोलो, फिर पूछो कि git उसे कैसे treat करता है।'
    : 'No file is open. Open a file, then ask how git treats it.';
}

export function formatGitattributesNoWorkspace(
  language: GitattributesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई folder खुला नहीं है और कोई file भी नहीं, इसलिए मैं .gitattributes नहीं पढ़ सकता।'
    : 'No folder and no file are open, so I cannot read .gitattributes.';
}

export function formatGitattributesOutside(
  language: GitattributesLanguage = 'en',
): string {
  return language === 'hi'
    ? 'खुली file इस workspace के बाहर है, इसलिए यहाँ की .gitattributes उस पर लागू नहीं होती।'
    : 'The open file is outside this workspace, so this .gitattributes does not apply to it.';
}

export function formatGitattributesTooLarge(
  label: string,
  language: GitattributesLanguage = 'en',
): string {
  return language === 'hi'
    ? `${label} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा। इतनी बड़ी .gitattributes असामान्य है।`
    : `${label} is larger than one megabyte, so I did not read it. A .gitattributes that large is unusual.`;
}
