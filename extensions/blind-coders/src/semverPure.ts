/**
 * Semver range reader — pure TypeScript, no VS Code dependency,
 * no network, no registry lookup.
 *
 * Parses npm-style semantic version ranges (^1.2.3, ~1.2, >=1 <2,
 * 1.x, *, || alternatives, hyphen ranges, prereleases), explains
 * them in spoken English or Hindi with the lowest allowed example
 * and the upper bound, checks a dictated version against a range
 * saying which bound fails, and answers "latest allowed" honestly:
 * an exclusive upper bound has no single latest version, and what
 * is actually published is never claimed.
 *
 * Semantics follow node-semver: every comparator expands to
 * primitive bounds (>=, >, <=, <, =), build metadata (+...) is
 * ignored for ordering, and a prerelease version only satisfies a
 * comparator set when some comparator in that set names a
 * prerelease with the same major.minor.patch — so ^1.2.3 does not
 * allow 1.5.0-beta. Invalid ranges and non-range specs (tags like
 * "latest", file:, workspace:, URLs) are refused naming why,
 * never silently misread.
 */

export type SemverLanguage = 'en' | 'hi';

export interface SemVersion {
  major: number;
  minor: number;
  patch: number;
  /** Prerelease identifiers, e.g. ["beta", 1]; empty for a release. */
  prerelease: (string | number)[];
  /** Build metadata as written; ignored for ordering. */
  build?: string;
  /** The version exactly as written (leading v/= stripped). */
  raw: string;
}

export type ComparatorOp = '>=' | '>' | '<=' | '<' | '=';

export interface PrimitiveBound {
  op: ComparatorOp;
  version: SemVersion;
}

export interface RangeAlternative {
  /** This alternative exactly as written, e.g. "^1.2.3". */
  raw: string;
  /** Primitive bounds every version must pass (AND). */
  bounds: PrimitiveBound[];
  /**
   * major.minor.patch tuples whose prereleases may satisfy this
   * alternative (node-semver's prerelease gate).
   */
  prereleaseTuples: string[];
}

export interface SemverRange {
  raw: string;
  alternatives: RangeAlternative[];
}

export type RangeParse =
  | { ok: true; range: SemverRange }
  | { ok: false; error: string; errorHi: string };

export type VersionParse =
  | { ok: true; version: SemVersion }
  | { ok: false; error: string; errorHi: string };

function fail(error: string, errorHi: string): RangeParse {
  return { ok: false, error, errorHi };
}

const IDENT = /^[0-9A-Za-z-]+$/;

function parsePrerelease(
  text: string,
): (string | number)[] | undefined {
  const parts = text.split('.');
  const out: (string | number)[] = [];
  for (const part of parts) {
    if (part === '' || !IDENT.test(part)) {
      return undefined;
    }
    if (/^\d+$/.test(part)) {
      if (part.length > 1 && part.startsWith('0')) {
        return undefined; // numeric identifiers: no leading zeros
      }
      out.push(Number(part));
    } else {
      out.push(part);
    }
  }
  return out;
}

/** Parse a full version "1.2.3-beta.1+build" (leading v allowed). */
export function parseVersion(input: string): VersionParse {
  const text = input.trim().replace(/^v(?=\d)/, '');
  const match =
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(
      text,
    );
  if (!match) {
    return {
      ok: false,
      error: `"${input.trim()}" is not a full version like 1.2.3 or 1.2.3-beta.1.`,
      errorHi: `"${input.trim()}" पूरा version नहीं है, जैसे 1.2.3 या 1.2.3-beta.1 होना चाहिए।`,
    };
  }
  for (const part of [match[1], match[2], match[3]]) {
    if (part.length > 1 && part.startsWith('0')) {
      return {
        ok: false,
        error: `"${text}" has a leading zero in "${part}"; semantic versions do not allow that.`,
        errorHi: `"${text}" में "${part}" के आगे फ़ालतू zero है; semantic version में यह नहीं चलता।`,
      };
    }
  }
  const prerelease = match[4] ? parsePrerelease(match[4]) : [];
  if (prerelease === undefined) {
    return {
      ok: false,
      error: `"${text}" has an invalid prerelease part "${match[4]}"; use dot-separated letters, numbers and hyphens, with no leading zeros in numbers.`,
      errorHi: `"${text}" का prerelease हिस्सा "${match[4]}" सही नहीं है; dot से जुड़े अक्षर, नंबर और hyphen होने चाहिए, नंबरों के आगे फ़ालतू zero नहीं।`,
    };
  }
  if (
    match[5] !== undefined &&
    match[5].split('.').some((part) => part === '' || !IDENT.test(part))
  ) {
    return {
      ok: false,
      error: `"${text}" has invalid build metadata "${match[5]}".`,
      errorHi: `"${text}" का build metadata "${match[5]}" सही नहीं है।`,
    };
  }
  return {
    ok: true,
    version: {
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
      prerelease,
      build: match[5],
      raw: text,
    },
  };
}

export function formatVersion(version: SemVersion): string {
  const base = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease.length
    ? `${base}-${version.prerelease.join('.')}`
    : base;
}

function makeVersion(
  major: number,
  minor: number,
  patch: number,
  prerelease: (string | number)[] = [],
): SemVersion {
  const version: SemVersion = { major, minor, patch, prerelease, raw: '' };
  version.raw = formatVersion(version);
  return version;
}

/**
 * Semver precedence: compare major, minor, patch; a release beats
 * its prereleases; prerelease identifiers compare numerically when
 * numeric, ASCII when not, numeric below alphanumeric, and a
 * shorter list below a longer one it prefixes. Build is ignored.
 */
export function compareVersions(a: SemVersion, b: SemVersion): number {
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) {
      return a[key] < b[key] ? -1 : 1;
    }
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) {
    return 0;
  }
  if (a.prerelease.length === 0) {
    return 1;
  }
  if (b.prerelease.length === 0) {
    return -1;
  }
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < length; i++) {
    const left = a.prerelease[i];
    const right = b.prerelease[i];
    if (left === undefined) {
      return -1;
    }
    if (right === undefined) {
      return 1;
    }
    if (left === right) {
      continue;
    }
    if (typeof left === 'number' && typeof right === 'number') {
      return left < right ? -1 : 1;
    }
    if (typeof left === 'number') {
      return -1;
    }
    if (typeof right === 'number') {
      return 1;
    }
    return left < right ? -1 : 1;
  }
  return 0;
}

interface PartialVersion {
  /** Specified components; undefined where x, star or missing. */
  parts: (number | undefined)[];
  prerelease: (string | number)[];
  build?: string;
  raw: string;
}

function parsePartial(
  token: string,
): { partial: PartialVersion } | { error: string; errorHi: string } {
  const text = token.replace(/^v(?=[\d*xX])/, '');
  const match =
    /^(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(
      text,
    );
  if (!match) {
    return {
      error: `"${token}" is not a version or range part I recognise; use forms like ^1.2.3, ~1.2, >=1 <2, 1.x or 1.2.3 - 2.3.4.`,
      errorHi: `"${token}" कोई जाना-पहचाना version या range हिस्सा नहीं है; ^1.2.3, ~1.2, >=1 <2, 1.x या 1.2.3 - 2.3.4 जैसे रूप लिखिए।`,
    };
  }
  const parts: (number | undefined)[] = [];
  let wild = false;
  for (const part of [match[1], match[2], match[3]]) {
    if (part === undefined || /^[xX*]$/.test(part)) {
      wild = true;
      parts.push(undefined);
    } else {
      if (wild) {
        return {
          error: `"${token}" puts a number after an x; a wildcard swallows everything after it, like 1.x, not 1.x.3.`,
          errorHi: `"${token}" में x के बाद नंबर है; wildcard के बाद सब छूट जाता है, जैसे 1.x, न कि 1.x.3।`,
        };
      }
      if (part.length > 1 && part.startsWith('0')) {
        return {
          error: `"${token}" has a leading zero in "${part}"; semantic versions do not allow that.`,
          errorHi: `"${token}" में "${part}" के आगे फ़ालतू zero है; semantic version में यह नहीं चलता।`,
        };
      }
      parts.push(Number(part));
    }
  }
  const prerelease = match[4] ? parsePrerelease(match[4]) : [];
  if (prerelease === undefined) {
    return {
      error: `"${token}" has an invalid prerelease part "${match[4]}".`,
      errorHi: `"${token}" का prerelease हिस्सा "${match[4]}" सही नहीं है।`,
    };
  }
  if (prerelease.length > 0 && parts.some((part) => part === undefined)) {
    return {
      error: `"${token}" has a prerelease on a partial version; a prerelease needs all three numbers, like 1.2.3-beta.1.`,
      errorHi: `"${token}" में अधूरे version पर prerelease है; prerelease के लिए तीनों नंबर चाहिए, जैसे 1.2.3-beta.1।`,
    };
  }
  return {
    partial: { parts, prerelease, build: match[5], raw: text },
  };
}

function filled(partial: PartialVersion): SemVersion {
  return makeVersion(
    partial.parts[0] ?? 0,
    partial.parts[1] ?? 0,
    partial.parts[2] ?? 0,
    partial.prerelease,
  );
}

/** The exclusive ceiling of an x-range: 1.x -> <2.0.0-0. */
function xCeiling(partial: PartialVersion): SemVersion | undefined {
  const [major, minor] = partial.parts;
  if (major === undefined) {
    return undefined;
  }
  if (minor === undefined) {
    return makeVersion(major + 1, 0, 0, [0]);
  }
  return makeVersion(major, minor + 1, 0, [0]);
}

type ExpandResult =
  | { bounds: PrimitiveBound[] }
  | { error: string; errorHi: string };

function expandComparator(
  op: string,
  partial: PartialVersion,
): ExpandResult {
  const [major, minor, patch] = partial.parts;
  const full = patch !== undefined;
  const base = filled(partial);
  const bound = (boundOp: ComparatorOp, version: SemVersion) => ({
    op: boundOp,
    version,
  });
  switch (op) {
    case '':
    case '=':
    case '==': {
      if (full) {
        return { bounds: [bound('=', base)] };
      }
      const ceiling = xCeiling(partial);
      return {
        bounds: ceiling
          ? [bound('>=', base), bound('<', ceiling)]
          : [bound('>=', makeVersion(0, 0, 0))],
      };
    }
    case '^': {
      if (major === undefined) {
        return { bounds: [bound('>=', makeVersion(0, 0, 0))] };
      }
      // Caret: changes that do not modify the left-most non-zero
      // component; unspecified components widen the ceiling.
      let ceiling: SemVersion;
      if (major > 0 || minor === undefined) {
        ceiling = makeVersion(major + 1, 0, 0, [0]);
      } else if (minor > 0 || patch === undefined) {
        ceiling = makeVersion(0, minor + 1, 0, [0]);
      } else {
        ceiling = makeVersion(0, 0, patch + 1, [0]);
      }
      return { bounds: [bound('>=', base), bound('<', ceiling)] };
    }
    case '~': {
      if (major === undefined) {
        return { bounds: [bound('>=', makeVersion(0, 0, 0))] };
      }
      const ceiling =
        minor === undefined
          ? makeVersion(major + 1, 0, 0, [0])
          : makeVersion(major, minor + 1, 0, [0]);
      return { bounds: [bound('>=', base), bound('<', ceiling)] };
    }
    case '>=':
      return { bounds: [bound('>=', base)] };
    case '>': {
      if (full) {
        return { bounds: [bound('>', base)] };
      }
      // >1.2 means at least 1.3.0; >1 means at least 2.0.0.
      if (major === undefined) {
        return {
          error: `">*" can never match anything; a greater-than needs a version, like >1.2.3.`,
          errorHi: `">*" कभी किसी से नहीं मिलेगा; greater-than के लिए version चाहिए, जैसे >1.2.3।`,
        };
      }
      const floor =
        minor === undefined
          ? makeVersion(major + 1, 0, 0)
          : makeVersion(major, minor + 1, 0);
      return { bounds: [bound('>=', floor)] };
    }
    case '<': {
      if (full) {
        return { bounds: [bound('<', base)] };
      }
      if (major === undefined) {
        return {
          error: `"<*" can never match anything; a less-than needs a version, like <2.0.0.`,
          errorHi: `"<*" कभी किसी से नहीं मिलेगा; less-than के लिए version चाहिए, जैसे <2.0.0।`,
        };
      }
      // <1.2 means below 1.2.0, prereleases of 1.2.0 included out.
      return {
        bounds: [
          bound(
            '<',
            makeVersion(major, minor ?? 0, 0, full ? [] : [0]),
          ),
        ],
      };
    }
    case '<=': {
      if (full) {
        return { bounds: [bound('<=', base)] };
      }
      const ceiling = xCeiling(partial);
      return {
        bounds: ceiling ? [bound('<', ceiling)] : [bound('>=', makeVersion(0, 0, 0))],
      };
    }
    default:
      return {
        error: `"${op}" is not a range operator I recognise; use ^, ~, >=, >, <=, < or =.`,
        errorHi: `"${op}" कोई जाना-पहचाना range operator नहीं है; ^, ~, >=, >, <=, < या = लिखिए।`,
      };
  }
}

function expandHyphen(
  left: PartialVersion,
  right: PartialVersion,
): PrimitiveBound[] {
  const bounds: PrimitiveBound[] = [
    { op: '>=', version: filled(left) },
  ];
  if (right.parts[2] !== undefined) {
    bounds.push({ op: '<=', version: filled(right) });
  } else {
    const ceiling = xCeiling(right);
    if (ceiling) {
      bounds.push({ op: '<', version: ceiling });
    }
  }
  return bounds;
}

const NON_RANGE =
  /^(?:latest|next|beta|alpha|canary|stable|file:|link:|workspace:|portal:|git\+|git:|https?:|github:|npm:|catalog:|\/|\.\.?\/)/i;

function parseAlternative(rawAlt: string): RangeAlternative | RangeParse {
  const text = rawAlt.trim().replace(/,/g, ' ');
  if (text === '') {
    return {
      raw: rawAlt.trim() || '*',
      bounds: [{ op: '>=', version: makeVersion(0, 0, 0) }],
      prereleaseTuples: [],
    };
  }
  const bounds: PrimitiveBound[] = [];
  const tuples = new Set<string>();
  const noteTuples = (added: PrimitiveBound[]) => {
    for (const bound of added) {
      // A synthetic "-0" ceiling (from ^, ~, x-ranges) is not the
      // range naming a prerelease, so it never opens the gate.
      if (
        bound.version.prerelease.length > 0 &&
        !(
          bound.version.prerelease.length === 1 &&
          bound.version.prerelease[0] === 0
        )
      ) {
        tuples.add(
          `${bound.version.major}.${bound.version.minor}.${bound.version.patch}`,
        );
      }
    }
    bounds.push(...added);
  };
  // Hyphen range first: "1.2.3 - 2.3.4" (spaces around the hyphen
  // are what separate it from a prerelease hyphen).
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
  if (hyphen) {
    const left = parsePartial(hyphen[1]);
    if ('error' in left) {
      return fail(left.error, left.errorHi);
    }
    const right = parsePartial(hyphen[2]);
    if ('error' in right) {
      return fail(right.error, right.errorHi);
    }
    noteTuples(expandHyphen(left.partial, right.partial));
    return { raw: rawAlt.trim(), bounds, prereleaseTuples: [...tuples] };
  }
  // Comparators may be glued (">=1<2") or spaced (">=1 <2"); a
  // bare operator token (">= 1.2.3") joins the next token.
  const tokens = text
    .replace(/(>=|<=|==|>|<|=|\^|~)\s+(?=[\dvxX*])/g, '$1')
    .match(/(?:>=|<=|==|>|<|=|\^|~)?[^\s<>=^~]+/g);
  if (!tokens || tokens.join(' ').replace(/\s/g, '') !== text.replace(/\s/g, '')) {
    return fail(
      `"${rawAlt.trim()}" is not a version range I recognise; use forms like ^1.2.3, ~1.2, >=1 <2, 1.x, * or 1.2.3 - 2.3.4.`,
      `"${rawAlt.trim()}" कोई जाना-पहचाना version range नहीं है; ^1.2.3, ~1.2, >=1 <2, 1.x, * या 1.2.3 - 2.3.4 जैसे रूप लिखिए।`,
    );
  }
  for (const token of tokens) {
    const match = /^(>=|<=|==|>|<|=|\^|~)?(.+)$/.exec(token)!;
    const parsed = parsePartial(match[2]);
    if ('error' in parsed) {
      return fail(parsed.error, parsed.errorHi);
    }
    const expanded = expandComparator(match[1] ?? '', parsed.partial);
    if ('error' in expanded) {
      return fail(expanded.error, expanded.errorHi);
    }
    noteTuples(expanded.bounds);
  }
  return { raw: rawAlt.trim(), bounds, prereleaseTuples: [...tuples] };
}

/** Parse a full range: alternatives joined by ||. */
export function parseRange(input: string): RangeParse {
  const text = input.trim().replace(/^["']|["']$/g, '').trim();
  if (NON_RANGE.test(text)) {
    return fail(
      `"${text}" is not a semantic version range; it looks like a tag, a local path or a URL spec, which I cannot explain as versions without a registry lookup.`,
      `"${text}" semantic version range नहीं है; यह tag, local path या URL spec लगता है, जिसे registry देखे बिना version में नहीं समझाया जा सकता।`,
    );
  }
  if (text.includes('||') && text.split('||').some((part) => part.trim() === '')) {
    return fail(
      `"${text}" has an empty side around "||"; each side must be a range, like "^1.2.3 || ^2.0.0".`,
      `"${text}" में "||" के किसी तरफ़ खाली जगह है; हर तरफ़ range होना चाहिए, जैसे "^1.2.3 || ^2.0.0"।`,
    );
  }
  const alternatives: RangeAlternative[] = [];
  for (const part of text === '' ? ['*'] : text.split('||')) {
    const alternative = parseAlternative(part);
    if ('ok' in alternative) {
      return alternative;
    }
    alternatives.push(alternative);
  }
  return { ok: true, range: { raw: text || '*', alternatives } };
}

function boundPasses(bound: PrimitiveBound, version: SemVersion): boolean {
  const compared = compareVersions(version, bound.version);
  switch (bound.op) {
    case '>=':
      return compared >= 0;
    case '>':
      return compared > 0;
    case '<=':
      return compared <= 0;
    case '<':
      return compared < 0;
    case '=':
      return compared === 0;
  }
}

export interface SatisfyResult {
  satisfies: boolean;
  /** Index of the alternative that matched, when one did. */
  alternative?: number;
  /** Why not, in English and Hindi, naming the failing bound. */
  reason?: string;
  reasonHi?: string;
}

function failureReason(
  version: SemVersion,
  alternative: RangeAlternative,
  language: SemverLanguage,
): string {
  const spoken = formatVersion(version);
  for (const bound of alternative.bounds) {
    if (boundPasses(bound, version)) {
      continue;
    }
    const limit = formatVersion(bound.version);
    const plainLimit = `${bound.version.major}.${bound.version.minor}.${bound.version.patch}`;
    if (language === 'hi') {
      switch (bound.op) {
        case '>=':
          return `${spoken} सबसे कम ${limit} से नीचे है`;
        case '>':
          return `${spoken}, ${limit} से ऊपर नहीं है; ${limit} से strictly ऊपर चाहिए`;
        case '<':
          return `${spoken}, ${plainLimit} से नीचे नहीं है; ${plainLimit} और उससे ऊपर allowed नहीं है`;
        case '<=':
          return `${spoken} सबसे ज़्यादा ${limit} से ऊपर है`;
        case '=':
          return `सिर्फ़ ठीक ${limit} allowed है, ${spoken} नहीं`;
      }
    }
    switch (bound.op) {
      case '>=':
        return `${spoken} is below the minimum ${limit}`;
      case '>':
        return `${spoken} is not above ${limit}; it must be strictly above ${limit}`;
      case '<':
        return `${spoken} is not below ${plainLimit}; ${plainLimit} and anything above it is not allowed`;
      case '<=':
        return `${spoken} is above the maximum ${limit}`;
      case '=':
        return `only exactly ${limit} is allowed, not ${spoken}`;
    }
  }
  // Every bound passed, so the prerelease gate refused it.
  if (language === 'hi') {
    return `${spoken} एक prerelease है, और यह range किसी prerelease का नाम नहीं लेता, इसलिए prerelease versions allowed नहीं हैं`;
  }
  return `${spoken} is a prerelease, and this range names no prerelease, so prerelease versions are not allowed`;
}

export function satisfiesRange(
  version: SemVersion,
  range: SemverRange,
): SatisfyResult {
  const reasons: string[] = [];
  const reasonsHi: string[] = [];
  for (let i = 0; i < range.alternatives.length; i++) {
    const alternative = range.alternatives[i];
    const boundsPass = alternative.bounds.every((bound) =>
      boundPasses(bound, version),
    );
    const tuple = `${version.major}.${version.minor}.${version.patch}`;
    const gatePasses =
      version.prerelease.length === 0 ||
      alternative.prereleaseTuples.includes(tuple);
    if (boundsPass && gatePasses) {
      return { satisfies: true, alternative: i };
    }
    reasons.push(failureReason(version, alternative, 'en'));
    reasonsHi.push(failureReason(version, alternative, 'hi'));
  }
  return {
    satisfies: false,
    reason: reasons.join('; and for the other option, '),
    reasonHi: reasonsHi.join('; और दूसरे option के लिए, '),
  };
}

/** Lowest release version an alternative allows, as an example. */
function lowestExample(alternative: RangeAlternative): SemVersion | undefined {
  let candidate = makeVersion(0, 0, 0);
  for (const bound of alternative.bounds) {
    if (bound.op === '>=' || bound.op === '=') {
      if (compareVersions(bound.version, candidate) > 0) {
        candidate = bound.version;
      }
    } else if (bound.op === '>') {
      const next =
        bound.version.prerelease.length > 0
          ? makeVersion(
              bound.version.major,
              bound.version.minor,
              bound.version.patch,
            )
          : makeVersion(
              bound.version.major,
              bound.version.minor,
              bound.version.patch + 1,
            );
      if (compareVersions(next, candidate) > 0) {
        candidate = next;
      }
    }
  }
  // A prerelease floor is itself the example when the gate lets it
  // in; otherwise step to its release.
  const range: SemverRange = { raw: alternative.raw, alternatives: [alternative] };
  if (satisfiesRange(candidate, range).satisfies) {
    return candidate;
  }
  const release = makeVersion(candidate.major, candidate.minor, candidate.patch);
  return satisfiesRange(release, range).satisfies ? release : undefined;
}

interface UpperBound {
  kind: 'exclusive' | 'inclusive' | 'exact' | 'none';
  version?: SemVersion;
}

function upperBound(alternative: RangeAlternative): UpperBound {
  let result: UpperBound = { kind: 'none' };
  for (const bound of alternative.bounds) {
    if (bound.op === '=') {
      return { kind: 'exact', version: bound.version };
    }
    if (bound.op !== '<' && bound.op !== '<=') {
      continue;
    }
    const kind = bound.op === '<' ? 'exclusive' : 'inclusive';
    if (
      result.version === undefined ||
      compareVersions(bound.version, result.version) < 0 ||
      (compareVersions(bound.version, result.version) === 0 &&
        kind === 'exclusive')
    ) {
      result = { kind, version: bound.version };
    }
  }
  return result;
}

function describeAlternative(
  alternative: RangeAlternative,
  language: SemverLanguage,
): string {
  const exact = alternative.bounds.find((bound) => bound.op === '=');
  if (exact && alternative.bounds.length === 1) {
    const only = formatVersion(exact.version);
    return language === 'hi'
      ? `सिर्फ़ ठीक ${only}, कोई और version नहीं`
      : `exactly ${only} and nothing else`;
  }
  const parts: string[] = [];
  for (const bound of alternative.bounds) {
    const limit = formatVersion(bound.version);
    const plain = `${bound.version.major}.${bound.version.minor}.${bound.version.patch}`;
    if (language === 'hi') {
      if (bound.op === '>=') {
        parts.push(
          bound.version.major === 0 &&
            bound.version.minor === 0 &&
            bound.version.patch === 0 &&
            alternative.bounds.length === 1
            ? 'कोई भी version'
            : `${limit} या उससे ऊपर`,
        );
      } else if (bound.op === '>') {
        parts.push(`${limit} से strictly ऊपर`);
      } else if (bound.op === '<') {
        parts.push(`${plain} से नीचे, ${plain} खुद allowed नहीं`);
      } else if (bound.op === '<=') {
        parts.push(`${limit} तक, ${limit} समेत`);
      } else {
        parts.push(`ठीक ${limit}`);
      }
    } else if (bound.op === '>=') {
      parts.push(
        bound.version.major === 0 &&
          bound.version.minor === 0 &&
          bound.version.patch === 0 &&
          alternative.bounds.length === 1
          ? 'any version at all'
          : `${limit} or higher`,
      );
    } else if (bound.op === '>') {
      parts.push(`strictly above ${limit}`);
    } else if (bound.op === '<') {
      parts.push(`below ${plain}, with ${plain} itself not allowed`);
    } else if (bound.op === '<=') {
      parts.push(`up to and including ${limit}`);
    } else {
      parts.push(`exactly ${limit}`);
    }
  }
  return parts.join(language === 'hi' ? ', और ' : ', and ');
}

/** Spoken plain meaning with min/max examples. */
export function explainRange(
  range: SemverRange,
  language: SemverLanguage = 'en',
): string {
  const descriptions = range.alternatives.map((alternative) =>
    describeAlternative(alternative, language),
  );
  const examples: string[] = [];
  for (const alternative of range.alternatives) {
    const lowest = lowestExample(alternative);
    if (lowest) {
      examples.push(formatVersion(lowest));
    }
    const upper = upperBound(alternative);
    if (upper.kind === 'inclusive' && upper.version) {
      const top = formatVersion(upper.version);
      if (!examples.includes(top)) {
        examples.push(top);
      }
    } else if (upper.kind === 'exclusive' && upper.version) {
      // A high example just under the ceiling, e.g. 1.9.0 for
      // ^1.2.3 and 1.2.9 for ~1.2; skipped when none fits (the
      // lowest example is then also the highest release, ^0.0.3).
      const ceiling = upper.version;
      const candidates = [
        makeVersion(ceiling.major - 1, 9, 0),
        makeVersion(ceiling.major, ceiling.minor - 1, 9),
        makeVersion(ceiling.major, ceiling.minor, ceiling.patch - 1),
      ].filter(
        (candidate) =>
          candidate.major >= 0 && candidate.minor >= 0 && candidate.patch >= 0,
      );
      const single: SemverRange = {
        raw: alternative.raw,
        alternatives: [alternative],
      };
      const high = candidates.find(
        (candidate) =>
          satisfiesRange(candidate, single).satisfies &&
          !examples.includes(formatVersion(candidate)),
      );
      if (high) {
        examples.push(formatVersion(high));
      }
    } else if (upper.kind === 'none' && lowest) {
      const higher = makeVersion(lowest.major + 1, 0, 0);
      const single: SemverRange = {
        raw: alternative.raw,
        alternatives: [alternative],
      };
      if (satisfiesRange(higher, single).satisfies) {
        examples.push(formatVersion(higher));
      }
    }
  }
  const prereleaseNote = range.alternatives.some(
    (alternative) => alternative.prereleaseTuples.length > 0,
  )
    ? language === 'hi'
      ? ' Prerelease सिर्फ़ उसी major.minor.patch के लिए allowed है जिसका नाम range में है।'
      : ' Prereleases are allowed only for the major.minor.patch the range itself names.'
    : language === 'hi'
      ? ' Prerelease versions, जैसे beta, allowed नहीं हैं।'
      : ' Prerelease versions, like betas, are not allowed.';
  if (language === 'hi') {
    const joined = descriptions.join('; या ');
    const exampleText = examples.length
      ? ` उदाहरण के लिए ${examples.join(' और ')} allowed है।`
      : '';
    return `Version range "${range.raw}" का मतलब है: ${joined}।${exampleText}${prereleaseNote}`;
  }
  const joined = descriptions.join('; or ');
  const exampleText = examples.length
    ? ` For example, ${examples.join(' and ')} ${examples.length === 1 ? 'is' : 'are'} allowed.`
    : '';
  return `The version range "${range.raw}" means: ${joined}.${exampleText}${prereleaseNote}`;
}

export function formatCheckVersion(
  version: SemVersion,
  range: SemverRange,
  language: SemverLanguage = 'en',
): string {
  const result = satisfiesRange(version, range);
  const spoken = formatVersion(version);
  const buildNote = version.build
    ? language === 'hi'
      ? ` Build metadata "+${version.build}" ordering में गिना नहीं जाता।`
      : ` The build metadata "+${version.build}" does not count for ordering.`
    : '';
  if (language === 'hi') {
    return result.satisfies
      ? `हाँ, version ${spoken} range "${range.raw}" में allowed है।${buildNote}`
      : `नहीं, version ${spoken} range "${range.raw}" में allowed नहीं है, क्योंकि ${result.reasonHi}।${buildNote}`;
  }
  return result.satisfies
    ? `Yes, version ${spoken} is allowed by the range "${range.raw}".${buildNote}`
    : `No, version ${spoken} is not allowed by the range "${range.raw}", because ${result.reason}.${buildNote}`;
}

/**
 * "Latest allowed" without a registry: an inclusive/exact top is
 * named; an exclusive top is spoken as a bound with no single
 * latest version below it; no top is said plainly.
 */
export function formatLatestAllowed(
  range: SemverRange,
  language: SemverLanguage = 'en',
): string {
  const pieces: string[] = [];
  for (const alternative of range.alternatives) {
    const upper = upperBound(alternative);
    if (upper.kind === 'exact' && upper.version) {
      const only = formatVersion(upper.version);
      pieces.push(
        language === 'hi'
          ? `सिर्फ़ ठीक ${only} allowed है, वही सबसे ऊपर है`
          : `only exactly ${only} is allowed, so that is the top`,
      );
    } else if (upper.kind === 'inclusive' && upper.version) {
      const top = formatVersion(upper.version);
      pieces.push(
        language === 'hi'
          ? `सबसे ऊपर allowed version ${top} है, ${top} समेत`
          : `the highest allowed version is ${top}, including ${top} itself`,
      );
    } else if (upper.kind === 'exclusive' && upper.version) {
      const plain = `${upper.version.major}.${upper.version.minor}.${upper.version.patch}`;
      pieces.push(
        language === 'hi'
          ? `${plain} से नीचे का कोई भी version चल सकता है, लेकिन ${plain} खुद allowed नहीं है, इसलिए range के अंदर कोई एक सबसे latest version नहीं है`
          : `anything below ${plain} can qualify, but ${plain} itself is not allowed, so there is no single latest version inside the range`,
      );
    } else {
      pieces.push(
        language === 'hi'
          ? 'इस range की कोई ऊपरी सीमा नहीं है'
          : 'this range has no upper bound at all',
      );
    }
  }
  const joined = pieces.join(language === 'hi' ? '; या ' : '; or ');
  if (language === 'hi') {
    return `Range "${range.raw}" के लिए: ${joined}। असल में सबसे नया published version registry देखे बिना नहीं बताया जा सकता, और मैं registry नहीं देख रहा।`;
  }
  return `For the range "${range.raw}": ${joined}. Which version is actually the newest published one needs a registry lookup, which I am not doing.`;
}

export function formatRangeInvalid(
  input: string,
  parsed: { error: string; errorHi: string },
  language: SemverLanguage = 'en',
): string {
  return language === 'hi'
    ? `"${input}" सही version range नहीं है: ${parsed.errorHi}`
    : `"${input}" is not a valid version range: ${parsed.error}`;
}

export function formatRangeNotFound(language: SemverLanguage = 'en'): string {
  return language === 'hi'
    ? 'Cursor के पास कोई version range नहीं मिला। किसी dependency की line पर cursor रखिए, जैसे "^1.2.3", या range बोलकर कहिए।'
    : 'I found no version range near the cursor. Put the cursor on a dependency line, like "^1.2.3", or say the range out loud.';
}

export function formatRangeNoEditor(language: SemverLanguage = 'en'): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है, इसलिए cursor पर कोई version range नहीं है। Range बोलकर कहिए, जैसे "explain version range caret 1.2.3"।'
    : 'No file is open, so there is no version range at the cursor. Say the range out loud, like "explain version range ^1.2.3".';
}

const RANGE_LIKE =
  /^(?:\^|~|>=|<=|==|>|<|=)?v?\d+(?:\.(?:\d+|[xX*])){0,2}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$|^[*xX]$|^(?:\^|~|>=|<=|>|<|=)/;

function looksLikeRange(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '') {
    return false;
  }
  if (NON_RANGE.test(trimmed) && !/^\d/.test(trimmed)) {
    // A tag/path in a dependency value is still the thing the user
    // means; the handler refuses it by name instead of "not found".
    return /^(?:latest|next|beta|alpha|canary|stable|file:|link:|workspace:|portal:|git\+|git:|https?:|github:|npm:|catalog:)/i.test(
      trimmed,
    );
  }
  return trimmed
    .split('||')
    .every((side) =>
      side
        .trim()
        .split(/\s+-\s+|\s+/)
        .every((token) => RANGE_LIKE.test(token.replace(/,$/, ''))),
    );
}

/**
 * The range in a selection: the trimmed text itself, quotes and a
 * trailing comma stripped, when it is range-shaped (valid or not —
 * an invalid range-shaped selection gets a refusal, not silence).
 */
export function findRangeInSelection(text: string): string | undefined {
  const trimmed = text
    .trim()
    .replace(/^["']|["'],?$/g, '')
    .replace(/,$/, '')
    .trim();
  return looksLikeRange(trimmed) ? trimmed : undefined;
}

/**
 * The range on a line: the quoted string the cursor sits in when
 * it is range-shaped, else the range-shaped quoted value on the
 * line (a package.json dependency line, cursor on the name), else
 * a bare range token at the cursor (Cargo/requirements style).
 */
export function findRangeInLine(
  line: string,
  character?: number,
): string | undefined {
  const quoted: { text: string; start: number; end: number }[] = [];
  for (const match of line.matchAll(/"([^"]*)"|'([^']*)'/g)) {
    quoted.push({
      text: match[1] ?? match[2] ?? '',
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  if (character !== undefined) {
    const inside = quoted.find(
      (entry) => character >= entry.start && character <= entry.end,
    );
    if (inside && looksLikeRange(inside.text)) {
      return inside.text.trim();
    }
  }
  // Prefer a value after a colon/equals (the dependency's range)
  // over a key that merely looks numeric.
  for (const entry of quoted) {
    const before = line.slice(0, entry.start);
    if (/[:=]\s*$/.test(before) && looksLikeRange(entry.text)) {
      return entry.text.trim();
    }
  }
  for (const entry of quoted) {
    if (looksLikeRange(entry.text)) {
      return entry.text.trim();
    }
  }
  if (character !== undefined) {
    const tokenPattern = /[^\s"',;]+/g;
    for (const match of line.matchAll(tokenPattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (character >= start && character <= end) {
        const token = match[0].replace(/^[([{]+|[)\]}]+$/g, '');
        if (looksLikeRange(token)) {
          return token;
        }
      }
    }
  }
  return undefined;
}
