/**
 * Changelog reader — pure TypeScript, no VS Code dependency.
 *
 * Parses Keep-a-Changelog style files (## [1.2.0] - 2026-01-01,
 * ## [Unreleased], ### Added / Changed / Deprecated / Removed /
 * Fixed / Security) and common variants (## v1.2.0,
 * # 1.2.0 (2026-01-01), ## Version 1.2.0, setext === / ---
 * underline headings) and speaks the latest release, one named
 * version, or the list of versions. Read-only and offline: the
 * handler only reads a local file.
 *
 * Honesty rules: a version or date is spoken only when the file
 * states it, the Unreleased section is named as unreleased and
 * never presented as a release, markdown links are spoken as
 * their link text only (URLs are never read aloud), and long
 * lists are capped with the remainder counted. Asked in Hindi,
 * answers are spoken in Hindi (Devanagari); entries themselves
 * are read as written.
 */

export type ChangelogLanguage = 'en' | 'hi';

/** File names looked for, in priority order within a folder. */
export const CHANGELOG_FILE_NAMES = [
  'CHANGELOG.md',
  'HISTORY.md',
  'CHANGES.md',
  'NEWS.md',
] as const;

/** Entries spoken per section; the rest are counted. */
export const CHANGELOG_ENTRIES_PER_SECTION_CAP = 5;
/** Version headings spoken in a list; the rest are counted. */
export const CHANGELOG_VERSION_LIST_CAP = 12;
/** Versions named when a requested version is not found. */
export const CHANGELOG_AVAILABLE_CAP = 10;
/** One entry is never spoken longer than this. */
export const CHANGELOG_ENTRY_MAX_CHARS = 160;

export interface ChangelogSection {
  /** Canonical name ("Added"), another heading as written, or
   * "" for entries listed directly under the version. */
  name: string;
  entries: string[];
}

export interface ChangelogRelease {
  /** The version as written, without a leading v or brackets.
   * Undefined for the Unreleased section. */
  version?: string;
  unreleased: boolean;
  /** The date as written, when the heading states one. */
  date?: string;
  sections: ChangelogSection[];
}

export interface Changelog {
  releases: ChangelogRelease[];
}

const KNOWN_SECTIONS = [
  'Added',
  'Changed',
  'Deprecated',
  'Removed',
  'Fixed',
  'Security',
] as const;

const SECTION_LABEL_HI: Record<string, string> = {
  Added: 'जोड़ा गया',
  Changed: 'बदला गया',
  Deprecated: 'पुराना घोषित',
  Removed: 'हटाया गया',
  Fixed: 'ठीक किया गया',
  Security: 'सुरक्षा',
};

/** Is this file name a changelog (the open-file check)? */
export function isChangelogFileName(name: string): boolean {
  const base = name.split(/[\\/]/).pop() ?? name;
  return /^(?:changelog|history|changes|news)(?:\.(?:md|markdown|txt))?$/i.test(
    base,
  );
}

/**
 * Clean one entry for speaking: links become their text, URLs
 * are dropped entirely, code/emphasis markers come off, HTML
 * tags are stripped, whitespace collapses, and the result is
 * capped in length at a word boundary.
 */
export function cleanChangelogEntry(raw: string): string {
  let text = raw;
  // Linked images and images first, then inline/reference links:
  // only the visible text is ever spoken.
  text = text.replace(/\[!\[([^\]]*)\]\([^)]*\)\]\([^)]*\)/g, '$1');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/!\[([^\]]*)\]\[[^\]]*\]/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1');
  // Autolinks and bare URLs are never read aloud.
  text = text.replace(/<https?:\/\/[^>\s]+>/gi, '');
  text = text.replace(/<[^>\s]+@[^>\s]+>/g, '');
  text = text.replace(/\bhttps?:\/\/\S+/gi, '');
  text = text.replace(/\bwww\.\S+/gi, '');
  // Inline code and emphasis markers.
  text = text.replace(/``([^`]*)``/g, '$1');
  text = text.replace(/`([^`]*)`/g, '$1');
  text = text.replace(/(\*\*|__)(.+?)\1/g, '$2');
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/~~(.+?)~~/g, '$1');
  // HTML tags keep their text.
  text = text.replace(/<[^>]+>/g, '');
  text = text.replace(/\s+/g, ' ').trim();
  // Empty brackets/parens left behind by a dropped URL.
  text = text.replace(/\(\s*\)/g, '').replace(/\[\s*\]/g, '').trim();
  text = text.replace(/\s+([,.;:!?])/g, '$1');
  if (text.length > CHANGELOG_ENTRY_MAX_CHARS) {
    const cut = text.slice(0, CHANGELOG_ENTRY_MAX_CHARS);
    const lastSpace = cut.lastIndexOf(' ');
    text = `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()}…`;
  }
  return text;
}

interface Heading {
  level: number;
  text: string;
}

const VERSION_RE =
  /^(?:version\s+|release\s+)?\[?v?(\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?(?:\+[0-9A-Za-z.-]+)?)\]?(?=$|[\s\-–—:(])/i;

const DATE_RE =
  /\b(\d{4}-\d{2}-\d{2}|\d{4}\/\d{2}\/\d{2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/i;

function parseVersionHeading(
  text: string,
): { version?: string; unreleased: boolean; date?: string } | undefined {
  const unreleased = /^\[?unreleased\]?(?=$|[\s\-–—:(])/i.exec(text);
  if (unreleased) {
    return { unreleased: true };
  }
  const match = VERSION_RE.exec(text);
  if (!match) {
    return undefined;
  }
  const rest = text.slice(match[0].length);
  const date = DATE_RE.exec(rest)?.[1];
  return { version: match[1], unreleased: false, date };
}

function sectionName(text: string): string | undefined {
  // Strip brackets, trailing colons and emoji/symbols around the
  // word itself ("### ✨ Added", "### Fixed 🎉").
  const cleaned = text
    .replace(/[\[\]]/g, '')
    .replace(/^[^\p{L}]+/u, '')
    .replace(/[^\p{L}]+$/u, '')
    .trim();
  const known = KNOWN_SECTIONS.find(
    (name) => name.toLowerCase() === cleaned.toLowerCase(),
  );
  return known;
}

/**
 * Parse a changelog. Headings inside code fences are ignored,
 * link-reference definitions at the bottom are not entries, and
 * a non-version heading at or above the version heading's level
 * (## Contributors after the releases) closes the release so its
 * bullets are never read as changes.
 */
export function parseChangelog(text: string): Changelog {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const releases: ChangelogRelease[] = [];
  let current: ChangelogRelease | undefined;
  let currentLevel = 0;
  let section: ChangelogSection | undefined;
  let inFence = false;
  let fenceMarker = '';
  // Consecutive plain lines form one paragraph entry.
  let paragraphOpen = false;

  const ensureSection = (): ChangelogSection => {
    if (!section) {
      section = { name: '', entries: [] };
      current?.sections.push(section);
    }
    return section;
  };
  const addEntry = (raw: string): void => {
    const cleaned = cleanChangelogEntry(raw);
    if (cleaned) {
      ensureSection().entries.push(cleaned);
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    const fence = /^\s*(```+|~~~+)/.exec(line);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceMarker = fence[1][0];
      } else if (fence[1][0] === fenceMarker) {
        inFence = false;
      }
      paragraphOpen = false;
      continue;
    }
    if (inFence || trimmed === '') {
      paragraphOpen = false;
      continue;
    }
    // Link-reference definitions ("[1.2.0]: https://…") and HTML
    // comments are never entries.
    if (/^\[[^\]]+\]:\s*\S+/.test(trimmed) || /^<!--/.test(trimmed)) {
      paragraphOpen = false;
      continue;
    }

    // Headings: ATX, or setext underline on the next line.
    let heading: Heading | undefined;
    const atx = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(trimmed);
    if (atx) {
      heading = { level: atx[1].length, text: atx[2].trim() };
    } else if (i + 1 < lines.length) {
      const underline = lines[i + 1].trim();
      if (/^=+$/.test(underline)) {
        heading = { level: 1, text: trimmed };
        i += 1;
      } else if (
        /^-+$/.test(underline) &&
        (parseVersionHeading(trimmed) || sectionName(trimmed))
      ) {
        // --- is also a horizontal rule, so only a version or
        // section line counts as a setext heading under it.
        heading = { level: 2, text: trimmed };
        i += 1;
      }
    }

    if (heading) {
      paragraphOpen = false;
      const versionHeading = parseVersionHeading(heading.text);
      if (versionHeading) {
        current = { ...versionHeading, sections: [] };
        currentLevel = heading.level;
        section = undefined;
        releases.push(current);
        continue;
      }
      if (current) {
        const known = sectionName(heading.text);
        if (known) {
          // A known section name counts even at the version's
          // own level (## 1.2.0 then ## Added).
          section =
            current.sections.find((s) => s.name === known) ??
            { name: known, entries: [] };
          if (!current.sections.includes(section)) {
            current.sections.push(section);
          }
          continue;
        }
        if (heading.level > currentLevel) {
          // Another subsection (### Notes): spoken as written,
          // capped so a long heading cannot dominate.
          const name = cleanChangelogEntry(heading.text).slice(0, 60);
          section = { name, entries: [] };
          current.sections.push(section);
          continue;
        }
        // Same-or-higher non-version heading closes the release.
        current = undefined;
        section = undefined;
      }
      continue;
    }

    if (!current) {
      continue;
    }
    const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      paragraphOpen = false;
      // A task-list checkbox is not part of the entry.
      addEntry(bullet[1].replace(/^\[[ xX]\]\s+/, ''));
      continue;
    }
    // Indented continuation of the previous entry.
    const active = section;
    if (
      /^\s{2,}\S/.test(line) &&
      active &&
      active.entries.length > 0 &&
      !paragraphOpen
    ) {
      const last = active.entries.length - 1;
      active.entries[last] = cleanChangelogEntry(
        `${active.entries[last]} ${trimmed}`,
      );
      continue;
    }
    // A plain paragraph under a version is an entry as written;
    // consecutive lines merge into one.
    if (paragraphOpen && active && active.entries.length > 0) {
      const last = active.entries.length - 1;
      active.entries[last] = cleanChangelogEntry(
        `${active.entries[last]} ${trimmed}`,
      );
    } else {
      addEntry(trimmed);
      paragraphOpen = true;
    }
  }

  // Drop sections that ended up empty; keep the release itself
  // so "version X, no entries listed" can be said honestly.
  for (const release of releases) {
    release.sections = release.sections.filter(
      (s) => s.entries.length > 0,
    );
  }
  return { releases };
}

function entryCount(release: ChangelogRelease): number {
  return release.sections.reduce((sum, s) => sum + s.entries.length, 0);
}

function normalizeVersion(version: string): string {
  return version.trim().replace(/^\[|\]$/g, '').replace(/^v/i, '');
}

/**
 * Find a release by version. "1.2" matches a "1.2.0" heading
 * (and the heading's own version is what gets spoken); the
 * word "unreleased" finds the Unreleased section.
 */
export function findChangelogRelease(
  changelog: Changelog,
  version: string,
): ChangelogRelease | undefined {
  const wanted = normalizeVersion(version);
  if (/^unreleased$/i.test(wanted)) {
    return changelog.releases.find((r) => r.unreleased);
  }
  const exact = changelog.releases.find(
    (r) => r.version !== undefined && r.version === wanted,
  );
  if (exact) {
    return exact;
  }
  const padded = /^\d+\.\d+$/.test(wanted) ? `${wanted}.0` : undefined;
  if (padded) {
    return changelog.releases.find((r) => r.version === padded);
  }
  const unpadded = /^(\d+\.\d+)\.0$/.exec(wanted)?.[1];
  if (unpadded) {
    return changelog.releases.find((r) => r.version === unpadded);
  }
  return undefined;
}

function sectionLabel(name: string, language: ChangelogLanguage): string {
  if (name === '') {
    return language === 'hi' ? 'अन्य बदलाव' : 'Other entries';
  }
  if (language === 'hi') {
    return SECTION_LABEL_HI[name] ?? name;
  }
  return name;
}

function speakSections(
  release: ChangelogRelease,
  language: ChangelogLanguage,
): string[] {
  const parts: string[] = [];
  for (const section of release.sections) {
    const shown = section.entries
      .slice(0, CHANGELOG_ENTRIES_PER_SECTION_CAP)
      .map((entry) => entry.replace(/[,.;]+$/, ''));
    const rest = section.entries.length - shown.length;
    const label = sectionLabel(section.name, language);
    if (language === 'hi') {
      const more = rest > 0 ? `; और ${rest} और` : '';
      const nounHi = section.entries.length === 1 ? 'प्रविष्टि' : 'प्रविष्टियाँ';
      parts.push(
        `${label}: ${section.entries.length} ${nounHi}: ${shown.join('; ')}${more}।`,
      );
    } else {
      const noun = section.entries.length === 1 ? 'entry' : 'entries';
      const more = rest > 0 ? `; and ${rest} more` : '';
      parts.push(
        `${label}: ${section.entries.length} ${noun}: ${shown.join('; ')}${more}.`,
      );
    }
  }
  return parts;
}

function speakRelease(
  release: ChangelogRelease,
  lead: string,
  language: ChangelogLanguage,
): string {
  if (entryCount(release) === 0) {
    return language === 'hi'
      ? `${lead} इसके नीचे कोई प्रविष्टि नहीं लिखी है।`
      : `${lead} No entries are listed under it.`;
  }
  return [lead, ...speakSections(release, language)].join(' ');
}

function noVersions(
  fileName: string,
  language: ChangelogLanguage,
): string {
  return language === 'hi'
    ? `${fileName} मिली, लेकिन उसमें कोई संस्करण शीर्षक नहीं मिला, इसलिए मैं कोई बदलाव नहीं पढ़ सकता।`
    : `I found ${fileName}, but it has no version headings I can read, so I cannot read any changes from it.`;
}

/**
 * "What changed in the latest version" / "read the changelog":
 * the newest released version, with the Unreleased section
 * named (and counted) separately when it has entries — never
 * presented as a release. With only an Unreleased section, that
 * section is read and said to be unreleased.
 */
export function formatLatestChangelog(
  text: string,
  fileName: string,
  language: ChangelogLanguage = 'en',
): string {
  const changelog = parseChangelog(text);
  const unreleased = changelog.releases.find((r) => r.unreleased);
  const latest = changelog.releases.find((r) => !r.unreleased);
  if (!latest && !unreleased) {
    return noVersions(fileName, language);
  }
  if (!latest && unreleased) {
    const lead =
      language === 'hi'
        ? `${fileName} में अभी कोई जारी संस्करण नहीं है। जारी नहीं हुआ खंड (Unreleased) यह है।`
        : `${fileName} has no released version yet. Its Unreleased section, which is not a release, is this.`;
    return speakRelease(unreleased, lead, language);
  }
  const release = latest as ChangelogRelease;
  const datePart =
    language === 'hi'
      ? release.date
        ? `, तारीख़ ${release.date}`
        : ', कोई तारीख़ नहीं लिखी है'
      : release.date
        ? `, dated ${release.date}`
        : ', with no date listed';
  const lead =
    language === 'hi'
      ? `${fileName} में सबसे नया जारी संस्करण ${release.version} है${datePart}।`
      : `The latest release in ${fileName} is version ${release.version}${datePart}.`;
  const parts: string[] = [];
  if (unreleased && entryCount(unreleased) > 0) {
    parts.push(
      language === 'hi'
        ? `${fileName} में जारी नहीं हुआ खंड (Unreleased) भी है, जिसमें ${entryCount(unreleased)} ${entryCount(unreleased) === 1 ? 'प्रविष्टि है' : 'प्रविष्टियाँ हैं'}; वह कोई जारी संस्करण नहीं है।`
        : `${fileName} also has an Unreleased section with ${entryCount(unreleased)} ${entryCount(unreleased) === 1 ? 'entry' : 'entries'}; that is not a release.`,
    );
  }
  parts.push(speakRelease(release, lead, language));
  return parts.join(' ');
}

/** "What changed in version 1.2.0" — that version, or an honest
 * not-found naming the versions that are available, capped. */
export function formatChangelogVersion(
  text: string,
  fileName: string,
  version: string,
  language: ChangelogLanguage = 'en',
): string {
  const changelog = parseChangelog(text);
  if (changelog.releases.length === 0) {
    return noVersions(fileName, language);
  }
  const release = findChangelogRelease(changelog, version);
  if (!release) {
    const available = changelog.releases.map((r) =>
      r.unreleased
        ? language === 'hi'
          ? 'जारी नहीं हुआ खंड (Unreleased)'
          : 'Unreleased'
        : (r.version as string),
    );
    const shown = available.slice(0, CHANGELOG_AVAILABLE_CAP);
    const rest = available.length - shown.length;
    if (/^unreleased$/i.test(normalizeVersion(version))) {
      return language === 'hi'
        ? `${fileName} में जारी नहीं हुआ खंड (Unreleased) नहीं है। उपलब्ध संस्करण हैं: ${shown.join(', ')}${rest > 0 ? `, और ${rest} और` : ''}।`
        : `${fileName} has no Unreleased section. Versions available: ${shown.join(', ')}${rest > 0 ? `, and ${rest} more` : ''}.`;
    }
    return language === 'hi'
      ? `संस्करण ${normalizeVersion(version)} ${fileName} में नहीं है। उपलब्ध संस्करण हैं: ${shown.join(', ')}${rest > 0 ? `, और ${rest} और` : ''}।`
      : `Version ${normalizeVersion(version)} is not in ${fileName}. Versions available: ${shown.join(', ')}${rest > 0 ? `, and ${rest} more` : ''}.`;
  }
  if (release.unreleased) {
    const lead =
      language === 'hi'
        ? `${fileName} का जारी नहीं हुआ खंड (Unreleased) यह है; वह कोई जारी संस्करण नहीं है।`
        : `The Unreleased section of ${fileName}, which is not a release, is this.`;
    return speakRelease(release, lead, language);
  }
  const datePart =
    language === 'hi'
      ? release.date
        ? `, तारीख़ ${release.date}`
        : ', कोई तारीख़ नहीं लिखी है'
      : release.date
        ? `, dated ${release.date}`
        : ', with no date listed';
  const lead =
    language === 'hi'
      ? `${fileName} में संस्करण ${release.version}${datePart}।`
      : `Version ${release.version} in ${fileName}${datePart}.`;
  return speakRelease(release, lead, language);
}

/** "List versions in the changelog" — headings capped, dates
 * spoken only when the file states them. */
export function formatChangelogVersions(
  text: string,
  fileName: string,
  language: ChangelogLanguage = 'en',
): string {
  const changelog = parseChangelog(text);
  if (changelog.releases.length === 0) {
    return noVersions(fileName, language);
  }
  const labels = changelog.releases.map((r) => {
    if (r.unreleased) {
      return language === 'hi'
        ? 'जारी नहीं हुआ खंड (Unreleased)'
        : 'Unreleased (not a release)';
    }
    return r.date ? `${r.version} (${r.date})` : (r.version as string);
  });
  const shown = labels.slice(0, CHANGELOG_VERSION_LIST_CAP);
  const rest = labels.length - shown.length;
  if (language === 'hi') {
    return `${fileName} में ${labels.length} संस्करण शीर्षक हैं: ${shown.join(', ')}${rest > 0 ? `, और ${rest} और` : ''}।`;
  }
  const noun = labels.length === 1 ? 'version heading' : 'version headings';
  return `${fileName} has ${labels.length} ${noun}: ${shown.join(', ')}${rest > 0 ? `, and ${rest} more` : ''}.`;
}

/** No changelog found: name exactly what was looked for. */
export function formatChangelogNotFound(
  language: ChangelogLanguage = 'en',
): string {
  const names = CHANGELOG_FILE_NAMES.join(', ');
  return language === 'hi'
    ? `मुझे कोई changelog नहीं मिली। मैंने खुली फ़ाइल के पास और workspace की जड़ तक के फ़ोल्डरों में ${names} खोजीं।`
    : `I could not find a changelog. I looked for ${names} beside the open file and in the folders up to the workspace root.`;
}

/** Over the size cap: refused honestly, never half-read. */
export function formatChangelogTooLarge(
  fileName: string,
  language: ChangelogLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
    : `${fileName} is larger than 1 megabyte, so I did not read it.`;
}
