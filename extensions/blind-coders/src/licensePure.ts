/**
 * License reader — pure TypeScript, no VS Code dependency.
 *
 * Identifies common licenses from short distinctive text
 * fingerprints (never from the file name alone, and never by
 * copying whole license texts into this repo) and speaks a plain
 * summary: commercial use, keeping the notice, copyleft or not,
 * patent grant, and the warranty disclaimer. Anything it cannot
 * fingerprint is "unknown", said honestly — a wrong license name
 * is worse than none. This is a reading aid, not legal advice,
 * and the summary says so.
 *
 * Dependency licenses come only from license fields already
 * declared in a local package.json / package-lock.json. They are
 * reported as declared, not verified, and nothing here touches
 * the network.
 */

export type LicenseLanguage = 'en' | 'hi';

export type LicenseId =
  | 'mit'
  | 'apache-2.0'
  | 'gpl-2.0'
  | 'gpl-3.0'
  | 'gpl'
  | 'lgpl'
  | 'agpl'
  | 'bsd-2-clause'
  | 'bsd-3-clause'
  | 'isc'
  | 'mpl-2.0'
  | 'unlicense'
  | 'cc0'
  | 'proprietary'
  | 'unknown';

export interface LicenseInfo {
  id: LicenseId;
  /** Spoken name, e.g. "MIT license". */
  name: string;
  commercial: 'yes' | 'no' | 'unknown';
  /** Must the copyright/license notice be kept when redistributing? */
  keepNotice: 'yes' | 'no' | 'unknown';
  copyleft: 'none' | 'weak' | 'strong' | 'network' | 'unknown';
  patent: 'yes' | 'no-explicit' | 'unknown';
  warranty: 'none' | 'unknown';
}

export interface CopyrightLine {
  /** Years exactly as written, e.g. "2020-2024", when present. */
  years?: string;
  /** Holder exactly as written. */
  holder: string;
}

const INFO: Record<LicenseId, Omit<LicenseInfo, 'id'>> = {
  mit: {
    name: 'MIT license',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'none',
    patent: 'no-explicit',
    warranty: 'none',
  },
  'apache-2.0': {
    name: 'Apache License 2.0',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'none',
    patent: 'yes',
    warranty: 'none',
  },
  'gpl-2.0': {
    name: 'GNU General Public License version 2',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'strong',
    patent: 'no-explicit',
    warranty: 'none',
  },
  'gpl-3.0': {
    name: 'GNU General Public License version 3',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'strong',
    patent: 'yes',
    warranty: 'none',
  },
  gpl: {
    name: 'GNU General Public License, version not clear from the text',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'strong',
    patent: 'unknown',
    warranty: 'none',
  },
  lgpl: {
    name: 'GNU Lesser General Public License',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'weak',
    patent: 'unknown',
    warranty: 'none',
  },
  agpl: {
    name: 'GNU Affero General Public License',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'network',
    patent: 'yes',
    warranty: 'none',
  },
  'bsd-2-clause': {
    name: 'BSD 2-Clause license',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'none',
    patent: 'no-explicit',
    warranty: 'none',
  },
  'bsd-3-clause': {
    name: 'BSD 3-Clause license',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'none',
    patent: 'no-explicit',
    warranty: 'none',
  },
  isc: {
    name: 'ISC license',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'none',
    patent: 'no-explicit',
    warranty: 'none',
  },
  'mpl-2.0': {
    name: 'Mozilla Public License 2.0',
    commercial: 'yes',
    keepNotice: 'yes',
    copyleft: 'weak',
    patent: 'yes',
    warranty: 'none',
  },
  unlicense: {
    name: 'Unlicense, a public domain dedication',
    commercial: 'yes',
    keepNotice: 'no',
    copyleft: 'none',
    patent: 'no-explicit',
    warranty: 'none',
  },
  cc0: {
    name: 'CC0 1.0, a public domain dedication',
    commercial: 'yes',
    keepNotice: 'no',
    copyleft: 'none',
    patent: 'no-explicit',
    warranty: 'none',
  },
  proprietary: {
    name: 'proprietary, all rights reserved',
    commercial: 'no',
    keepNotice: 'unknown',
    copyleft: 'unknown',
    patent: 'no-explicit',
    warranty: 'unknown',
  },
  unknown: {
    name: 'unknown',
    commercial: 'unknown',
    keepNotice: 'unknown',
    copyleft: 'unknown',
    patent: 'unknown',
    warranty: 'unknown',
  },
};

/** Lowercase, collapse whitespace and smart quotes for matching. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ');
}

/**
 * Fingerprint a license text. Order matters: AGPL/LGPL texts also
 * contain plain-GPL phrases, and BSD-3 contains BSD-2's clauses,
 * so the more specific licenses are checked first. A bare title
 * with no grant language is not enough for the permissive ones.
 */
export function identifyLicense(text: string): LicenseInfo {
  const t = normalize(text ?? '');
  const has = (...phrases: string[]): boolean =>
    phrases.every((phrase) => t.includes(phrase));
  const any = (...phrases: string[]): boolean =>
    phrases.some((phrase) => t.includes(phrase));

  let id: LicenseId = 'unknown';
  if (
    has('gnu affero general public license') ||
    has('affero general public license')
  ) {
    id = 'agpl';
  } else if (
    any(
      'gnu lesser general public license',
      'gnu library general public license',
    )
  ) {
    id = 'lgpl';
  } else if (has('gnu general public license')) {
    if (any('version 3, 29 june 2007', 'version 3 of the license', 'version 3')) {
      id = 'gpl-3.0';
    } else if (
      any('version 2, june 1991', 'version 2 of the license', 'version 2')
    ) {
      id = 'gpl-2.0';
    } else {
      id = 'gpl';
    }
  } else if (
    any(
      'mozilla public license version 2.0',
      'mozilla public license, version 2.0',
      'mozilla public license 2.0',
    )
  ) {
    id = 'mpl-2.0';
  } else if (
    (has('apache license') && has('version 2.0')) ||
    has('licensed under the apache license')
  ) {
    id = 'apache-2.0';
  } else if (
    has('redistribution and use in source and binary forms') &&
    any('neither the name of', 'may not be used to endorse')
  ) {
    id = 'bsd-3-clause';
  } else if (
    has('redistribution and use in source and binary forms') &&
    any('redistributions of source code must retain', 'conditions are met')
  ) {
    id = 'bsd-2-clause';
  } else if (
    has(
      'permission to use, copy, modify, and/or distribute this software for any purpose with or without fee',
    )
  ) {
    id = 'isc';
  } else if (
    has('permission is hereby granted, free of charge') &&
    any(
      'deal in the software without restriction',
      'the above copyright notice and this permission notice shall be included',
    )
  ) {
    id = 'mit';
  } else if (
    any(
      'this is free and unencumbered software released into the public domain',
      'anyone is free to copy, modify, publish, use, compile, sell, or distribute this software',
    )
  ) {
    id = 'unlicense';
  } else if (
    any(
      'cc0 1.0 universal',
      'the person who associated a work with this deed has dedicated the work to the public domain',
      'waiving all of his or her rights to the work worldwide',
    )
  ) {
    id = 'cc0';
  } else if (
    // "All rights reserved" alone is NOT proprietary — it sits on
    // top of plenty of MIT/BSD files. It only counts with words
    // that actually withhold permission, and no grant above matched.
    any(
      'proprietary and confidential',
      'this software is proprietary',
      'unauthorized copying of this',
      'no part of this software may be reproduced',
      'no part of this program may be reproduced',
      'may not be used, copied, modified, or distributed without',
      'all rights reserved. no part',
    ) ||
    (has('all rights reserved') &&
      any('proprietary', 'confidential', 'without prior written permission'))
  ) {
    id = 'proprietary';
  }
  return { id, ...INFO[id] };
}

/** Is this basename a license file? LICENSE, LICENCE.md, COPYING… */
export function isLicenseFileName(baseName: string): boolean {
  const name = baseName.trim();
  // A source module called license.ts is code, not a license text.
  if (/\.(?:ts|tsx|js|jsx|mjs|cjs|py|java|c|h|cpp|rs|go|rb|php|json|ya?ml|toml)$/i.test(name)) {
    return false;
  }
  return /^(?:licen[cs]e|copying)(?:[-._].*)?$/i.test(name);
}

/**
 * First copyright holder/year, name as written. Requires a year or
 * a ©/(c) mark so generic clauses ("the copyright holder may…")
 * never become a person's name.
 */
export function extractCopyright(text: string): CopyrightLine | undefined {
  const lines = (text ?? '').split(/\r?\n/);
  for (const line of lines.slice(0, 200)) {
    const match =
      /(?:copyright|©)\s*(?:\(c\))?\s*(\d{4}(?:\s*[-–—]\s*\d{2,4})?)?\s*[:,-]?\s+(.+)$/i.exec(
        line.trim(),
      ) ??
      /^\(c\)\s*(\d{4}(?:\s*[-–—]\s*\d{2,4})?)\s+(.+)$/i.exec(line.trim());
    if (!match) {
      continue;
    }
    const years = match[1]?.replace(/\s+/g, '');
    let holder = match[2]
      .replace(/\.?\s*all rights reserved\.?$/i, '')
      .replace(/[.\s]+$/, '')
      .trim();
    if (!years && !/©|\(c\)/i.test(line)) {
      continue;
    }
    if (
      !holder ||
      holder.length > 80 ||
      /^(?:holder|owner|notice|license|and)\b/i.test(holder) ||
      /\b(?:shall|must|may not|is hereby)\b/i.test(holder)
    ) {
      continue;
    }
    holder = holder.replace(/\s+/g, ' ');
    return years ? { years, holder } : { holder };
  }
  return undefined;
}

function summaryEn(info: LicenseInfo, copyright?: CopyrightLine): string {
  const parts: string[] = [];
  if (info.id === 'unknown') {
    parts.push(
      'I could not identify this license from its text, so I will not guess what it allows.',
    );
  } else if (info.id === 'proprietary') {
    parts.push(
      'This looks proprietary: all rights reserved, so using, copying or selling it needs the owner\u2019s permission. It is not an open source license, and it grants no patent rights.',
    );
  } else {
    parts.push(`This is the ${info.name}.`);
    parts.push(
      info.commercial === 'yes'
        ? 'You can use it commercially.'
        : 'Commercial use is not clearly allowed.',
    );
    parts.push(
      info.keepNotice === 'yes'
        ? 'You must keep the copyright and license notice when you redistribute it.'
        : 'You do not have to keep a copyright notice.',
    );
    parts.push(
      info.copyleft === 'none'
        ? 'It is not copyleft, so your own code does not have to be open source.'
        : info.copyleft === 'weak'
          ? info.id === 'mpl-2.0'
            ? 'It has file-level copyleft: changes to the covered files themselves must be shared under the same license, but the rest of your project can stay closed.'
            : 'It has weak copyleft: changes to the library itself must be shared under the same license, but an app that merely uses the library can stay closed.'
          : info.copyleft === 'network'
            ? 'It is strong network copyleft: if you run a modified version for users over a network, you must offer them its source code under the same license.'
            : 'It is copyleft: if you distribute a modified or combined version, it must be under the same license with source code available.',
    );
    parts.push(
      info.patent === 'yes'
        ? 'It includes an explicit patent grant from contributors.'
        : info.patent === 'no-explicit'
          ? 'It does not mention an explicit patent grant.'
          : 'Whether it grants patent rights is not clear from the text I matched.',
    );
    if (info.warranty === 'none') {
      parts.push('It comes with no warranty.');
    }
  }
  if (copyright) {
    parts.push(
      copyright.years
        ? `Copyright ${copyright.years}, ${copyright.holder}.`
        : `Copyright holder: ${copyright.holder}.`,
    );
  }
  parts.push('This is a plain summary, not legal advice.');
  return parts.join(' ');
}

function summaryHi(info: LicenseInfo, copyright?: CopyrightLine): string {
  const parts: string[] = [];
  if (info.id === 'unknown') {
    parts.push(
      'Main is license ko iske text se pehchan nahi paya, isliye yeh kya allow karta hai, iska andaza nahi lagaunga.',
    );
  } else if (info.id === 'proprietary') {
    parts.push(
      'Yeh proprietary lagta hai: all rights reserved, isliye ise use, copy ya bechne ke liye owner ki permission chahiye. Yeh open source license nahi hai, aur patent rights bhi nahi deta.',
    );
  } else {
    parts.push(`Yeh ${info.name} hai.`);
    parts.push(
      info.commercial === 'yes'
        ? 'Aap ise commercially use kar sakte hain.'
        : 'Commercial use saaf taur par allowed nahi lagta.',
    );
    parts.push(
      info.keepNotice === 'yes'
        ? 'Redistribute karte waqt copyright aur license notice rakhna zaroori hai.'
        : 'Copyright notice rakhna zaroori nahi hai.',
    );
    parts.push(
      info.copyleft === 'none'
        ? 'Yeh copyleft nahi hai, isliye aapka apna code open source karna zaroori nahi.'
        : info.copyleft === 'weak'
          ? info.id === 'mpl-2.0'
            ? 'Isme file-level copyleft hai: covered files mein badlav usi license ke under share karne honge, lekin baaki project band reh sakta hai.'
            : 'Isme weak copyleft hai: library mein badlav usi license ke under share karne honge, lekin library use karne wala app band reh sakta hai.'
          : info.copyleft === 'network'
            ? 'Yeh strong network copyleft hai: agar aap modified version network par users ko dete hain, to unhe uska source code usi license ke under dena hoga.'
            : 'Yeh copyleft hai: modified ya combined version distribute karne par woh usi license ke under, source code ke saath, dena hoga.',
    );
    parts.push(
      info.patent === 'yes'
        ? 'Isme contributors ki taraf se saaf patent grant shamil hai.'
        : info.patent === 'no-explicit'
          ? 'Isme saaf patent grant ka zikr nahi hai.'
          : 'Patent rights milte hain ya nahi, matched text se saaf nahi hai.',
    );
    if (info.warranty === 'none') {
      parts.push('Iske saath koi warranty nahi milti.');
    }
  }
  if (copyright) {
    parts.push(
      copyright.years
        ? `Copyright ${copyright.years}, ${copyright.holder}.`
        : `Copyright holder: ${copyright.holder}.`,
    );
  }
  parts.push('Yeh sirf ek saral summary hai, legal advice nahi.');
  return parts.join(' ');
}

export function formatLicenseSummary(
  text: string,
  language: LicenseLanguage = 'en',
  fileName?: string,
): string {
  const info = identifyLicense(text);
  const copyright = extractCopyright(text);
  const body =
    language === 'hi' ? summaryHi(info, copyright) : summaryEn(info, copyright);
  if (!fileName) {
    return body;
  }
  return language === 'hi'
    ? `${fileName} padha. ${body}`
    : `Read ${fileName}. ${body}`;
}

export function formatNoLicenseFile(
  language: LicenseLanguage = 'en',
): string {
  return language === 'hi'
    ? 'Workspace ke root mein koi LICENSE, LICENCE ya COPYING file nahi mili, isliye project ka license nahi bata sakta. Koi license file khol kar phir poochiye.'
    : 'I found no LICENSE, LICENCE or COPYING file in the workspace root, so I cannot tell this project\u2019s license. Open a license file and ask again.';
}

// --- Declared dependency licenses (local fields only) --------------------

export interface DeclaredDependencyLicenses {
  /** Total dependency entries inspected. */
  total: number;
  /** Entries with no declared license field. */
  undeclared: number;
  /** Declared license string -> entry count, most common first. */
  counts: Array<{ license: string; count: number }>;
  /** A few "name: license" examples, capped. */
  examples: string[];
}

export const MAX_DECLARED_EXAMPLES = 6;
export const MAX_DECLARED_LICENSE_KINDS = 8;

function licenseFieldValue(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) {
    return value.trim().slice(0, 60);
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((entry) => licenseFieldValue(entry))
      .filter((entry): entry is string => Boolean(entry));
    return parts.length ? parts.join(' or ').slice(0, 60) : undefined;
  }
  if (value && typeof value === 'object') {
    const type = (value as Record<string, unknown>).type;
    if (typeof type === 'string' && type.trim()) {
      return type.trim().slice(0, 60);
    }
  }
  return undefined;
}

function packageNameFromLockPath(path: string): string {
  const marker = 'node_modules/';
  const at = path.lastIndexOf(marker);
  return at >= 0 ? path.slice(at + marker.length) : path;
}

/**
 * Collect declared license fields from a package-lock.json text
 * (packages table, plus the legacy nested dependencies table) and,
 * if given, dependency objects in package.json. The project's own
 * top-level "license" field is not a dependency and is ignored.
 * Returns undefined when nothing local declares anything.
 */
export function collectDeclaredDependencyLicenses(
  lockText?: string,
  packageJsonText?: string,
): DeclaredDependencyLicenses | undefined {
  const entries: Array<{ name: string; license?: string }> = [];
  const addObjectTable = (
    table: unknown,
    nameOf: (key: string) => string,
    skipRoot: boolean,
  ): void => {
    if (!table || typeof table !== 'object') {
      return;
    }
    for (const [key, value] of Object.entries(
      table as Record<string, unknown>,
    )) {
      if (skipRoot && key === '') {
        continue;
      }
      if (!value || typeof value !== 'object') {
        continue;
      }
      const record = value as Record<string, unknown>;
      entries.push({
        name: nameOf(key),
        license:
          licenseFieldValue(record.license) ??
          licenseFieldValue(record.licenses),
      });
      // Legacy lockfiles nest a dependencies table per package.
      if (record.dependencies && typeof record.dependencies === 'object') {
        addObjectTable(record.dependencies, (k) => k, false);
      }
    }
  };

  if (lockText) {
    try {
      const lock = JSON.parse(lockText) as Record<string, unknown>;
      if (lock.packages && typeof lock.packages === 'object') {
        addObjectTable(lock.packages, packageNameFromLockPath, true);
      } else if (lock.dependencies) {
        addObjectTable(lock.dependencies, (k) => k, false);
      }
    } catch {
      // A malformed lockfile declares nothing we can trust.
    }
  }
  if (entries.length === 0 && packageJsonText) {
    try {
      const pkg = JSON.parse(packageJsonText) as Record<string, unknown>;
      for (const field of ['dependencies', 'devDependencies']) {
        const table = pkg[field];
        if (!table || typeof table !== 'object') {
          continue;
        }
        for (const [name, value] of Object.entries(
          table as Record<string, unknown>,
        )) {
          // A normal version string declares no license; only an
          // object entry carrying one counts.
          if (value && typeof value === 'object') {
            const record = value as Record<string, unknown>;
            entries.push({
              name,
              license:
                licenseFieldValue(record.license) ??
                licenseFieldValue(record.licenses),
            });
          }
        }
      }
    } catch {
      // Malformed package.json: nothing declared.
    }
  }
  if (entries.length === 0) {
    return undefined;
  }
  const byLicense = new Map<string, number>();
  let undeclared = 0;
  const examples: string[] = [];
  for (const entry of entries) {
    if (!entry.license) {
      undeclared += 1;
      continue;
    }
    byLicense.set(entry.license, (byLicense.get(entry.license) ?? 0) + 1);
    if (examples.length < MAX_DECLARED_EXAMPLES) {
      examples.push(`${entry.name}: ${entry.license}`);
    }
  }
  if (byLicense.size === 0) {
    return undefined;
  }
  const counts = [...byLicense.entries()]
    .map(([license, count]) => ({ license, count }))
    .sort((a, b) => b.count - a.count || a.license.localeCompare(b.license));
  return { total: entries.length, undeclared, counts, examples };
}

export function formatDeclaredDependencyLicenses(
  declared: DeclaredDependencyLicenses | undefined,
  language: LicenseLanguage = 'en',
): string {
  if (!declared) {
    return language === 'hi'
      ? 'Local package.json ya lockfile mein dependencies ke license fields declared nahi mile, isliye main andaza nahi lagaunga. Main network par check nahi karta.'
      : 'No dependency license fields are declared in the local package.json or lockfile, so I will not guess. I do not check the network.';
  }
  const shown = declared.counts.slice(0, MAX_DECLARED_LICENSE_KINDS);
  const hiddenKinds = declared.counts.length - shown.length;
  if (language === 'hi') {
    const list = shown
      .map((entry) => `${entry.count} par ${entry.license}`)
      .join(', ');
    const more = hiddenKinds > 0 ? `, aur ${hiddenKinds} aur license kinds` : '';
    const missing =
      declared.undeclared > 0
        ? ` ${declared.undeclared} entries mein license declared nahi hai.`
        : '';
    return `Local lockfile ke hisaab se ${declared.total} dependency entries mein se declared licenses hain: ${list}${more}.${missing} Yeh sirf declared fields hain, verified nahi, aur main network par check nahi karta. Yeh legal advice nahi hai.`;
  }
  const list = shown
    .map(
      (entry) =>
        `${entry.count} ${entry.count === 1 ? 'entry declares' : 'entries declare'} ${entry.license}`,
    )
    .join(', ');
  const more =
    hiddenKinds > 0 ? `, and ${hiddenKinds} more license kinds` : '';
  const missing =
    declared.undeclared > 0
      ? ` ${declared.undeclared} ${declared.undeclared === 1 ? 'entry declares' : 'entries declare'} no license.`
      : '';
  const examples = declared.examples.length
    ? ` For example: ${declared.examples.join('; ')}.`
    : '';
  return `From the local lockfile, of ${declared.total} dependency entries: ${list}${more}.${missing}${examples} These are declared fields only, not verified, and I do not check the network. This is not legal advice.`;
}
