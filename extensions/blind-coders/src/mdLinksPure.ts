/**
 * Markdown link checker — pure TypeScript, no VS Code dependency,
 * no network, ever.
 *
 * Extracts links and images from a markdown document (inline,
 * reference-style, autolinks, bare URLs and HTML <a>/<img>),
 * ignoring fenced code blocks and inline code spans, then checks
 * what can be checked offline:
 *
 * - relative file links: does the target exist? (the caller
 *   supplies existence through a lookup — workspace fs in the
 *   handler, a map in tests)
 * - heading anchors: "#slug" against this file's headings, and
 *   "other.md#slug" against the linked file's headings when the
 *   caller could read it. Slugs follow GitHub's rules, including
 *   "-1" suffixes for repeated headings.
 * - empty links: [text]() and [text](#).
 * - duplicate heading anchors: two headings that slugify alike.
 *
 * External links (http, https, mailto, …) are only counted and
 * are always reported as unchecked — this feature is offline by
 * design and never fetches anything.
 */

export type MdLinksLanguage = 'en' | 'hi';

export interface MdLink {
  kind: 'link' | 'image';
  /** Link text / image alt text, as written. */
  text: string;
  /** Destination exactly as written ('' for an empty link). */
  target: string;
  /** 1-based line and column of the opening bracket / tag. */
  line: number;
  column: number;
  /** How it was written: inline, reference, autolink or html. */
  form: 'inline' | 'reference' | 'autolink' | 'html';
}

export interface MdHeading {
  text: string;
  /** GitHub slug, with "-1"/"-2" suffixes for repeats applied. */
  slug: string;
  /** Slug before the repeat suffix. */
  baseSlug: string;
  level: number;
  line: number;
}

export type MdLinkIssueKind = 'missing-file' | 'broken-anchor' | 'empty';

export interface MdLinkIssue {
  kind: MdLinkIssueKind;
  line: number;
  column: number;
  text: string;
  target: string;
  linkKind: 'link' | 'image';
  /** Decoded relative path for missing-file, slug for anchors. */
  detail: string;
}

export interface MdLinkReport {
  links: MdLink[];
  headings: MdHeading[];
  totalLinks: number;
  totalImages: number;
  /** External destinations, counted but never fetched. */
  externalCount: number;
  /** Relative file targets whose existence was actually checked. */
  checkedFileCount: number;
  /** Relative targets the caller could not check (unsaved file,
   *  over the caller's cap, …). */
  uncheckedFileCount: number;
  /** Anchors into files that exist but whose headings were not
   *  readable (not markdown, too large, a folder, …). */
  uncheckedAnchorCount: number;
  brokenFiles: MdLinkIssue[];
  brokenAnchors: MdLinkIssue[];
  emptyLinks: MdLinkIssue[];
  /** Every navigable problem, in document order. */
  issues: MdLinkIssue[];
  duplicateAnchors: { slug: string; lines: number[] }[];
}

/**
 * What the caller knows about one decoded relative target path
 * (the part before any "#anchor", as written, "./" kept).
 * `exists: undefined` means "could not check".
 * `anchorSlugs` is the linked file's valid heading slugs when it
 * was readable markdown; undefined means anchors into it are
 * unchecked.
 */
export interface MdTargetLookup {
  exists?: boolean;
  anchorSlugs?: string[];
}

export type MdTargetResolver = (decodedPath: string) => MdTargetLookup;

/** Spoken lists are capped; the rest is counted, not read out. */
export const MAX_SPOKEN_ISSUES = 4;

// ---------------------------------------------------------------------------
// Slugify (GitHub heading anchors)
// ---------------------------------------------------------------------------

/**
 * GitHub's heading slug: lowercase, drop punctuation (keeping
 * letters, marks, numbers, underscores and hyphens — so Hindi
 * headings keep their Devanagari, combining marks included),
 * then each space becomes a hyphen. "Setup & Install!" becomes
 * "setup--install", exactly as GitHub renders it.
 */
export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_\- ]/gu, '')
    .replace(/ /g, '-');
}

/** Strip inline markdown so a heading slugs by its visible text. */
export function headingPlainText(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/(\*\*|__|\*|~~)/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1')
    .trim();
}

// ---------------------------------------------------------------------------
// Line masking: fences and inline code never contain links
// ---------------------------------------------------------------------------

interface MaskedLine {
  /** Original text with code replaced by spaces (columns kept). */
  text: string;
  /** True when the line is inside (or is) a fenced code block. */
  fenced: boolean;
}

function maskCodeSpans(line: string): string {
  const chars = [...line];
  let i = 0;
  while (i < chars.length) {
    if (chars[i] !== '`') {
      i += 1;
      continue;
    }
    let run = 0;
    while (i + run < chars.length && chars[i + run] === '`') {
      run += 1;
    }
    // Find a closing run of exactly the same length.
    let j = i + run;
    let closed = -1;
    while (j < chars.length) {
      if (chars[j] === '`') {
        let closing = 0;
        while (j + closing < chars.length && chars[j + closing] === '`') {
          closing += 1;
        }
        if (closing === run) {
          closed = j;
          break;
        }
        j += closing;
      } else {
        j += 1;
      }
    }
    if (closed === -1) {
      break; // Unclosed backticks are literal text.
    }
    for (let k = i; k < closed + run; k += 1) {
      chars[k] = ' ';
    }
    i = closed + run;
  }
  return chars.join('');
}

function maskDocument(text: string): MaskedLine[] {
  const lines = text.split(/\r\n|\r|\n/);
  const masked: MaskedLine[] = [];
  let fenceChar = '';
  let fenceLength = 0;
  for (const line of lines) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceChar) {
      masked.push({ text: ' '.repeat(line.length), fenced: true });
      if (
        fence &&
        fence[1][0] === fenceChar &&
        fence[1].length >= fenceLength &&
        fence[2].trim() === ''
      ) {
        fenceChar = '';
        fenceLength = 0;
      }
      continue;
    }
    // A backtick fence's info string may not contain backticks.
    if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
      fenceChar = fence[1][0];
      fenceLength = fence[1].length;
      masked.push({ text: ' '.repeat(line.length), fenced: true });
      continue;
    }
    masked.push({ text: maskCodeSpans(line), fenced: false });
  }
  return masked;
}

// ---------------------------------------------------------------------------
// Headings
// ---------------------------------------------------------------------------

export function extractHeadings(text: string): MdHeading[] {
  const masked = maskDocument(text);
  const rawLines = text.split(/\r\n|\r|\n/);
  const headings: MdHeading[] = [];
  const seen = new Map<string, number>();
  const push = (rawText: string, level: number, line: number) => {
    const plain = headingPlainText(rawText);
    if (!plain) {
      return;
    }
    const baseSlug = slugifyHeading(plain);
    const count = seen.get(baseSlug) ?? 0;
    seen.set(baseSlug, count + 1);
    headings.push({
      text: plain,
      slug: count === 0 ? baseSlug : `${baseSlug}-${count}`,
      baseSlug,
      level,
      line,
    });
  };
  for (let i = 0; i < masked.length; i += 1) {
    if (masked[i].fenced) {
      continue;
    }
    const line = rawLines[i];
    const atx = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (atx) {
      push(atx[2], atx[1].length, i + 1);
      continue;
    }
    // Setext: a text line underlined with === or ---. The text
    // line must not be blank, a list item, a quote or a rule.
    const underline = /^ {0,3}(=+|-+)\s*$/.exec(line);
    if (underline && i > 0 && !masked[i - 1].fenced) {
      const above = rawLines[i - 1];
      if (
        above.trim() !== '' &&
        !/^ {0,3}([-*+]|\d+[.)])\s/.test(above) &&
        !/^ {0,3}>/.test(above) &&
        !/^ {0,3}#{1,6}\s/.test(above)
      ) {
        push(above.trim(), underline[1][0] === '=' ? 1 : 2, i);
      }
    }
  }
  return headings;
}

/** Valid anchor slugs for a document, explicit HTML ids included. */
export function extractAnchorSlugs(text: string): string[] {
  const slugs = extractHeadings(text).map((heading) => heading.slug);
  const masked = maskDocument(text);
  for (const line of masked) {
    if (line.fenced) {
      continue;
    }
    for (const match of line.text.matchAll(
      /<a\b[^>]*?\b(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi,
    )) {
      slugs.push(match[1] ?? match[2]);
    }
  }
  return slugs;
}

// ---------------------------------------------------------------------------
// Link extraction
// ---------------------------------------------------------------------------

function normalizeReferenceLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

function unescapeMarkdown(value: string): string {
  return value.replace(/\\([\\`*_{}[\]()#+\-.!| ])/g, '$1');
}

// One left-to-right scan per line so a destination is consumed by
// the construct that owns it and never double-counted as a bare
// URL: HTML tag, inline/reference/shortcut link or image,
// <autolink>, then bare URL.
const LINK_SCAN = new RegExp(
  [
    // HTML <a href="…"> / <img src='…'>
    String.raw`<(?<htmlTag>a|img)\b[^>]*?\b(?:href|src)\s*=\s*(?:"(?<htmlDouble>[^"]*)"|'(?<htmlSingle>[^']*)')`,
    // Linked image [![alt](img)](dest): both halves count.
    String.raw`\[!\[(?<linkedAlt>(?:\\.|[^\]\\])*)\]\(\s*(?:<(?<linkedImgAngle>[^<>]*)>|(?<linkedImgDest>(?:\\.|[^()\s\\]|\([^()]*\))+)?)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)\]\(\s*(?:<(?<linkedAngle>[^<>]*)>|(?<linkedDest>(?:\\.|[^()\s\\]|\([^()]*\))+)?)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)`,
    // Inline / reference / shortcut link or image.
    String.raw`(?<bang>!)?\[(?<label>(?:\\.|[^\]\\])*)\](?:\(\s*(?:<(?<angleDest>[^<>]*)>|(?<bareDest>(?:\\.|[^()\s\\]|\([^()]*\))+)?)(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)|\[(?<refLabel>(?:\\.|[^\]\\])*)\])?`,
    // <https://…> / <mailto:…> / <someone@example.com>
    String.raw`<(?<auto>(?:[a-z][a-z0-9+.-]*:[^\s<>]+)|(?:[\w.+-]+@[\w-]+(?:\.[\w-]+)+))>`,
    // Bare URL (GitHub autolink extension).
    String.raw`(?<bareUrl>https?:\/\/[^\s<>\])"']+)`,
  ].join('|'),
  'gi',
);

const REFERENCE_DEF =
  /^ {0,3}\[((?:\\.|[^\]\\])+)\]:\s*(?:<([^<>]*)>|(\S+))?(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*$/;

export function extractLinks(text: string): MdLink[] {
  const masked = maskDocument(text);
  // Reference definitions first: [label]: destination. The first
  // definition wins, as in CommonMark. Definition lines are not
  // links themselves.
  const definitions = new Map<string, string>();
  const definitionLines = new Set<number>();
  masked.forEach((line, index) => {
    if (line.fenced) {
      return;
    }
    const match = REFERENCE_DEF.exec(line.text);
    if (!match || match[1].startsWith('^')) {
      return;
    }
    const label = normalizeReferenceLabel(match[1]);
    if (!definitions.has(label)) {
      definitions.set(label, match[2] ?? match[3] ?? '');
    }
    definitionLines.add(index);
  });

  const links: MdLink[] = [];
  masked.forEach((line, index) => {
    if (line.fenced || definitionLines.has(index)) {
      return;
    }
    LINK_SCAN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = LINK_SCAN.exec(line.text)) !== null) {
      const groups = match.groups ?? {};
      const column = match.index + 1;
      if (groups.htmlTag) {
        links.push({
          kind: groups.htmlTag.toLowerCase() === 'img' ? 'image' : 'link',
          text: '',
          target: groups.htmlDouble ?? groups.htmlSingle ?? '',
          line: index + 1,
          column,
          form: 'html',
        });
        continue;
      }
      if (groups.auto) {
        const target = /^[\w.+-]+@/.test(groups.auto)
          ? `mailto:${groups.auto}`
          : groups.auto;
        links.push({
          kind: 'link',
          text: groups.auto,
          target,
          line: index + 1,
          column,
          form: 'autolink',
        });
        continue;
      }
      if (groups.bareUrl) {
        // Trailing sentence punctuation is not part of the URL.
        let target = groups.bareUrl.replace(/[.,;:!?]+$/, '');
        while (
          target.endsWith(')') &&
          (target.match(/\)/g) ?? []).length >
            (target.match(/\(/g) ?? []).length
        ) {
          target = target.slice(0, -1);
        }
        links.push({
          kind: 'link',
          text: target,
          target,
          line: index + 1,
          column,
          form: 'autolink',
        });
        continue;
      }
      if (groups.linkedAlt !== undefined) {
        links.push({
          kind: 'image',
          text: groups.linkedAlt,
          target: unescapeMarkdown(
            groups.linkedImgAngle ?? groups.linkedImgDest ?? '',
          ),
          line: index + 1,
          column: column + 1,
          form: 'inline',
        });
        links.push({
          kind: 'link',
          text: groups.linkedAlt,
          target: unescapeMarkdown(
            groups.linkedAngle ?? groups.linkedDest ?? '',
          ),
          line: index + 1,
          column,
          form: 'inline',
        });
        continue;
      }
      // Bracketed construct. Footnotes are not links.
      const label = groups.label ?? '';
      if (label.startsWith('^')) {
        continue;
      }
      const kind = groups.bang ? 'image' : 'link';
      const hasParens = match[0].includes('](');
      if (hasParens) {
        links.push({
          kind,
          text: label,
          target: unescapeMarkdown(
            groups.angleDest ?? groups.bareDest ?? '',
          ),
          line: index + 1,
          column,
          form: 'inline',
        });
        continue;
      }
      if (groups.refLabel !== undefined) {
        // [text][label] or collapsed [text][].
        const wanted = normalizeReferenceLabel(
          groups.refLabel === '' ? label : groups.refLabel,
        );
        const target = definitions.get(wanted);
        if (target === undefined) {
          // No such definition: literal text in markdown, but a
          // writer almost certainly meant a link. Report it as
          // an empty-target link so it surfaces as broken.
          links.push({
            kind,
            text: label,
            target: '',
            line: index + 1,
            column,
            form: 'reference',
          });
        } else {
          links.push({
            kind,
            text: label,
            target,
            line: index + 1,
            column,
            form: 'reference',
          });
        }
        continue;
      }
      // Shortcut reference [label]: only a link when defined.
      const target = definitions.get(normalizeReferenceLabel(label));
      if (target !== undefined) {
        links.push({
          kind,
          text: label,
          target,
          line: index + 1,
          column,
          form: 'reference',
        });
      }
    }
  });
  return links;
}

// ---------------------------------------------------------------------------
// Classification and checking
// ---------------------------------------------------------------------------

export type MdTargetClass =
  | { type: 'empty' }
  | { type: 'external' }
  | { type: 'anchor'; slug: string }
  | { type: 'file'; path: string; slug?: string };

/** Decode %XX escapes; a malformed escape keeps the raw text. */
export function decodeLinkPath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function classifyTarget(rawTarget: string): MdTargetClass {
  const target = rawTarget.trim();
  if (target === '' || target === '#') {
    return { type: 'empty' };
  }
  // Any scheme (http, https, mailto, tel, ftp, …) or a
  // protocol-relative //host/path is external: counted, never
  // fetched.
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) {
    return { type: 'external' };
  }
  const hashIndex = target.indexOf('#');
  const pathPart = hashIndex === -1 ? target : target.slice(0, hashIndex);
  const slug =
    hashIndex === -1 ? undefined : decodeLinkPath(target.slice(hashIndex + 1));
  const cleanPath = decodeLinkPath(pathPart.split('?')[0]);
  if (cleanPath === '') {
    return slug ? { type: 'anchor', slug } : { type: 'empty' };
  }
  return { type: 'file', path: cleanPath, slug: slug || undefined };
}

/**
 * Resolve a decoded relative target against a directory (both
 * posix-style, "/" separated), normalizing "." and ".." without
 * touching the filesystem. A leading "/" in the target is kept
 * as-is for the caller to root at the workspace.
 */
export function resolveRelativePath(dir: string, target: string): string {
  if (target.startsWith('/')) {
    return normalizePosixPath(target);
  }
  const joined = dir ? `${dir.replace(/\/$/, '')}/${target}` : target;
  return normalizePosixPath(joined);
}

export function normalizePosixPath(value: string): string {
  const absolute = value.startsWith('/');
  const parts: string[] = [];
  for (const part of value.split('/')) {
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') {
        parts.pop();
      } else if (!absolute) {
        parts.push('..');
      }
      continue;
    }
    parts.push(part);
  }
  const joined = parts.join('/');
  return absolute ? `/${joined}` : joined || '.';
}

export function checkMdLinks(
  text: string,
  resolve: MdTargetResolver,
): MdLinkReport {
  const links = extractLinks(text);
  const headings = extractHeadings(text);
  const ownSlugs = new Set(extractAnchorSlugs(text));
  const report: MdLinkReport = {
    links,
    headings,
    totalLinks: links.filter((link) => link.kind === 'link').length,
    totalImages: links.filter((link) => link.kind === 'image').length,
    externalCount: 0,
    checkedFileCount: 0,
    uncheckedFileCount: 0,
    uncheckedAnchorCount: 0,
    brokenFiles: [],
    brokenAnchors: [],
    emptyLinks: [],
    issues: [],
    duplicateAnchors: [],
  };
  const byBaseSlug = new Map<string, number[]>();
  for (const heading of headings) {
    const lines = byBaseSlug.get(heading.baseSlug) ?? [];
    lines.push(heading.line);
    byBaseSlug.set(heading.baseSlug, lines);
  }
  for (const [slug, lines] of byBaseSlug) {
    if (lines.length > 1) {
      report.duplicateAnchors.push({ slug, lines });
    }
  }

  for (const link of links) {
    const classified = classifyTarget(link.target);
    const issue = (
      kind: MdLinkIssueKind,
      detail: string,
    ): MdLinkIssue => ({
      kind,
      line: link.line,
      column: link.column,
      text: link.text,
      target: link.target,
      linkKind: link.kind,
      detail,
    });
    if (classified.type === 'empty') {
      report.emptyLinks.push(issue('empty', ''));
      continue;
    }
    if (classified.type === 'external') {
      report.externalCount += 1;
      continue;
    }
    if (classified.type === 'anchor') {
      if (!ownSlugs.has(classified.slug)) {
        report.brokenAnchors.push(issue('broken-anchor', classified.slug));
      }
      continue;
    }
    const lookup = resolve(classified.path);
    if (lookup.exists === undefined) {
      report.uncheckedFileCount += 1;
      continue;
    }
    report.checkedFileCount += 1;
    if (!lookup.exists) {
      report.brokenFiles.push(issue('missing-file', classified.path));
      continue;
    }
    if (classified.slug) {
      if (lookup.anchorSlugs === undefined) {
        report.uncheckedAnchorCount += 1;
      } else if (!lookup.anchorSlugs.includes(classified.slug)) {
        report.brokenAnchors.push(
          issue('broken-anchor', `${classified.path}#${classified.slug}`),
        );
      }
    }
  }
  report.issues = [
    ...report.brokenFiles,
    ...report.brokenAnchors,
    ...report.emptyLinks,
  ].sort((a, b) => a.line - b.line || a.column - b.column);
  return report;
}

// ---------------------------------------------------------------------------
// Spoken formatting
// ---------------------------------------------------------------------------

function spokenIssueList(
  issues: MdLinkIssue[],
  language: MdLinksLanguage,
): string {
  const shown = issues
    .slice(0, MAX_SPOKEN_ISSUES)
    .map((issue) => {
      if (issue.kind === 'missing-file') {
        return language === 'hi'
          ? `line ${issue.line} par ${issue.detail} nahi mila`
          : `line ${issue.line} points to missing ${issue.detail}`;
      }
      if (issue.kind === 'broken-anchor') {
        return language === 'hi'
          ? `line ${issue.line} par #${issue.detail.split('#').pop()} naam ki heading nahi hai`
          : `line ${issue.line} points to missing heading #${issue.detail.split('#').pop()}`;
      }
      return language === 'hi'
        ? `line ${issue.line} par khaali link hai`
        : `line ${issue.line} has an empty link`;
    })
    .join('; ');
  const rest = issues.length - MAX_SPOKEN_ISSUES;
  if (rest <= 0) {
    return shown;
  }
  return language === 'hi'
    ? `${shown}; aur ${rest} aur`
    : `${shown}; and ${rest} more`;
}

export function formatMdLinkReport(
  report: MdLinkReport,
  fileName: string,
  language: MdLinksLanguage = 'en',
): string {
  const total = report.totalLinks + report.totalImages;
  if (total === 0) {
    return language === 'hi'
      ? `${fileName} mein koi link ya image nahi hai.`
      : `${fileName} has no links or images.`;
  }
  const parts: string[] = [];
  if (language === 'hi') {
    parts.push(
      `${fileName} mein ${report.totalLinks} links aur ${report.totalImages} images hain.`,
    );
    if (report.externalCount > 0) {
      parts.push(
        `${report.externalCount} external links check nahi kiye gaye, kyunki yeh check offline hai aur kuch fetch nahi karta.`,
      );
    }
    if (report.brokenFiles.length > 0) {
      parts.push(
        `${report.brokenFiles.length} toote file links: ${spokenIssueList(report.brokenFiles, language)}.`,
      );
    }
    if (report.brokenAnchors.length > 0) {
      parts.push(
        `${report.brokenAnchors.length} toote heading anchors: ${spokenIssueList(report.brokenAnchors, language)}.`,
      );
    }
    if (report.emptyLinks.length > 0) {
      parts.push(
        `${report.emptyLinks.length} khaali links: ${spokenIssueList(report.emptyLinks, language)}.`,
      );
    }
    if (report.duplicateAnchors.length > 0) {
      const dupes = report.duplicateAnchors
        .slice(0, MAX_SPOKEN_ISSUES)
        .map((dupe) => `#${dupe.slug} lines ${dupe.lines.join(' aur ')} par`)
        .join('; ');
      parts.push(
        `${report.duplicateAnchors.length} duplicate heading anchors hain: ${dupes}. GitHub doosri heading ko -1 suffix deta hai.`,
      );
    }
    if (report.uncheckedFileCount > 0) {
      parts.push(
        `${report.uncheckedFileCount} file links check nahi ho paye.`,
      );
    }
    if (report.uncheckedAnchorCount > 0) {
      parts.push(
        `${report.uncheckedAnchorCount} anchors doosri files mein hain jo padhi nahi ja sakin, isliye check nahi hue.`,
      );
    }
    if (report.issues.length === 0 && report.duplicateAnchors.length === 0) {
      parts.push('Jo kuch offline check ho sakta tha, sab theek hai.');
    } else if (report.issues.length > 0) {
      parts.push('Agla toota link sunne ke liye "next broken link" kaho.');
    }
    return parts.join(' ');
  }
  parts.push(
    `${fileName} has ${report.totalLinks} links and ${report.totalImages} images.`,
  );
  if (report.externalCount > 0) {
    parts.push(
      `${report.externalCount} external links were not checked, because this check is offline and fetches nothing.`,
    );
  }
  if (report.brokenFiles.length > 0) {
    parts.push(
      `${report.brokenFiles.length} broken file links: ${spokenIssueList(report.brokenFiles, language)}.`,
    );
  }
  if (report.brokenAnchors.length > 0) {
    parts.push(
      `${report.brokenAnchors.length} broken heading anchors: ${spokenIssueList(report.brokenAnchors, language)}.`,
    );
  }
  if (report.emptyLinks.length > 0) {
    parts.push(
      `${report.emptyLinks.length} empty links: ${spokenIssueList(report.emptyLinks, language)}.`,
    );
  }
  if (report.duplicateAnchors.length > 0) {
    const dupes = report.duplicateAnchors
      .slice(0, MAX_SPOKEN_ISSUES)
      .map((dupe) => `#${dupe.slug} on lines ${dupe.lines.join(' and ')}`)
      .join('; ');
    parts.push(
      `${report.duplicateAnchors.length} duplicate heading anchors: ${dupes}. GitHub gives the later heading a -1 suffix.`,
    );
  }
  if (report.uncheckedFileCount > 0) {
    parts.push(
      `${report.uncheckedFileCount} file links could not be checked.`,
    );
  }
  if (report.uncheckedAnchorCount > 0) {
    parts.push(
      `${report.uncheckedAnchorCount} anchors point into files that could not be read, so they were not checked.`,
    );
  }
  if (report.issues.length === 0 && report.duplicateAnchors.length === 0) {
    parts.push('Everything that can be checked offline is fine.');
  } else if (report.issues.length > 0) {
    parts.push('Say "next broken link" to jump to one.');
  }
  return parts.join(' ');
}

export function formatMdLinkStep(
  issue: MdLinkIssue,
  index: number,
  total: number,
  wrapped: boolean,
  language: MdLinksLanguage = 'en',
): string {
  const wrapNote = wrapped
    ? language === 'hi'
      ? 'File ke shuru se phir se. '
      : 'Wrapped to the top of the file. '
    : '';
  if (language === 'hi') {
    const what =
      issue.kind === 'missing-file'
        ? `${issue.detail} naam ki file nahi mili`
        : issue.kind === 'broken-anchor'
          ? `#${issue.detail.split('#').pop()} naam ki heading nahi hai`
          : 'yeh link khaali hai';
    return `${wrapNote}Toota link ${index + 1} of ${total}, line ${issue.line}: ${what}.`;
  }
  const what =
    issue.kind === 'missing-file'
      ? `points to missing ${issue.detail}`
      : issue.kind === 'broken-anchor'
        ? `points to missing heading #${issue.detail.split('#').pop()}`
        : 'is an empty link';
  const label = issue.text ? ` "${issue.text}"` : '';
  return `${wrapNote}Broken link ${index + 1} of ${total}, line ${issue.line}:${label} ${what}.`;
}

export function formatMdNoBrokenLinks(
  fileName: string,
  language: MdLinksLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} mein koi toota link nahi hai, jo offline check ho sakta tha. External links check nahi hote.`
    : `No broken links in ${fileName}, of the kind that can be checked offline. External links are not checked.`;
}

export function formatMdLinksNoEditor(
  language: MdLinksLanguage = 'en',
): string {
  return language === 'hi'
    ? 'Pehle ek markdown file kholo, phir links check karne ko kaho.'
    : 'Open a markdown file first, then ask me to check its links.';
}

export function formatMdLinksNotMarkdown(
  fileName: string,
  language: MdLinksLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} markdown file nahi hai. Link check sirf markdown files, jaise README.md, ke liye hai.`
    : `${fileName} is not a markdown file. The link check is for markdown files, like README.md.`;
}

export function isMarkdownFileName(fileName: string): boolean {
  return /\.(md|markdown|mdx)$/i.test(fileName);
}
