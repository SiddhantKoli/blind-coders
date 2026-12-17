/**
 * CODEOWNERS reader — pure TypeScript, no VS Code dependency.
 *
 * Parses a GitHub CODEOWNERS file (read-only, offline) and answers
 * who owns a file, who the owners are, and what the file says.
 * Pattern semantics follow GitHub's documented rules, which are
 * gitignore-like with honest exceptions:
 *  - the LAST matching pattern wins;
 *  - `*` matches anything except `/`, `**` crosses directories,
 *    `?` matches one character except `/`;
 *  - a leading `/` anchors to the repository root, a trailing `/`
 *    is a directory pattern, and a pattern with no slash matches
 *    at any level;
 *  - negation `!` is NOT supported by GitHub CODEOWNERS, so a
 *    `!` line is reported as unsupported and never applied;
 *  - `[ ]` character ranges are likewise not supported by GitHub,
 *    so brackets match literally;
 *  - an escaped `\#` matches a literal `#` (a plain `#` at line
 *    start is a comment).
 * GitLab-style `[Section]` headers (and optional `^[Section]`)
 * are recognised and named as GitLab sections; section default
 * owners apply to rules in the section that list none. A line
 * with a pattern but no owner is malformed on GitHub and is
 * counted and named as invalid, never guessed at. Owners are
 * spoken exactly as written (@user, @org/team, or an email).
 */

export type CodeownersLanguage = 'en' | 'hi';

export interface CodeownersRule {
  /** Pattern exactly as written, e.g. "/src/" or "*.js". */
  pattern: string;
  owners: string[];
  /** 1-based line number. */
  line: number;
  /** GitLab section name, when the rule sits in one. */
  section?: string;
  /** True when the rule sits in an optional ^[Section]. */
  optionalSection?: boolean;
}

export interface CodeownersSection {
  name: string;
  /** `^[Name]` — owners are optional in this GitLab section. */
  optional: boolean;
  defaultOwners: string[];
  line: number;
  ruleCount: number;
}

export interface CodeownersInvalid {
  line: number;
  text: string;
  reason: 'no-owner' | 'bad-owner';
}

export interface CodeownersFile {
  rules: CodeownersRule[];
  sections: CodeownersSection[];
  invalid: CodeownersInvalid[];
  /** Lines starting with `!`: unsupported by GitHub, not applied. */
  negations: { line: number; pattern: string }[];
}

const OWNER_RE =
  /^@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)?$|^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isOwnerToken(token: string): boolean {
  return OWNER_RE.test(token);
}

/** Parse CODEOWNERS text. Never throws; bad lines are reported. */
export function parseCodeowners(text: string): CodeownersFile {
  const rules: CodeownersRule[] = [];
  const sections: CodeownersSection[] = [];
  const invalid: CodeownersInvalid[] = [];
  const negations: { line: number; pattern: string }[] = [];
  let section: CodeownersSection | undefined;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    // GitLab section header: [Name], ^[Name], optionally with an
    // approval count [Name][2] and default owners after it.
    const header =
      /^(\^)?\[([^\]]+)\](?:\[\d+\])?\s*(.*)$/.exec(trimmed);
    const headerRest = header?.[3].trim() ?? '';
    const headerOwners = headerRest ? headerRest.split(/\s+/) : [];
    // A pattern like [abc].js @owner is not a section: only treat
    // [Name] as a header when what follows is empty or owners.
    if (header && headerOwners.every((owner) => isOwnerToken(owner))) {
      const owners = headerOwners;
      const bad: string[] = [];
      section = {
        name: header[2].trim(),
        optional: header[1] === '^',
        defaultOwners: bad.length ? [] : owners,
        line: lineNo,
        ruleCount: 0,
      };
      sections.push(section);
      if (bad.length) {
        invalid.push({ line: lineNo, text: trimmed, reason: 'bad-owner' });
      }
      continue;
    }
    const tokens = trimmed.split(/\s+/);
    const pattern = tokens[0];
    const owners = tokens.slice(1);
    if (pattern.startsWith('!')) {
      negations.push({ line: lineNo, pattern });
      continue;
    }
    const bad = owners.filter((owner) => !isOwnerToken(owner));
    if (bad.length) {
      invalid.push({ line: lineNo, text: trimmed, reason: 'bad-owner' });
      continue;
    }
    const effective =
      owners.length > 0 ? owners : (section?.defaultOwners ?? []);
    if (effective.length === 0 && !section?.optional) {
      invalid.push({ line: lineNo, text: trimmed, reason: 'no-owner' });
      continue;
    }
    rules.push({
      pattern,
      owners: effective,
      line: lineNo,
      section: section?.name,
      optionalSection: section?.optional,
    });
    if (section) {
      section.ruleCount += 1;
    }
  }
  return { rules, sections, invalid, negations };
}

// --- Pattern matching ---------------------------------------------------

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Compile a CODEOWNERS pattern body (no leading/trailing `/`). */
export function codeownersGlobToRegex(body: string): RegExp {
  let out = '^';
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '*') {
      if (body[i + 1] === '*') {
        if (body[i + 2] === '/') {
          out += '(?:[^/]+/)*'; // **/ — zero or more directories
          i += 3;
          continue;
        }
        if (i > 0 && body[i - 1] === '/' && i + 2 === body.length) {
          out = out.slice(0, -1) + '/.+'; // trailing /** — inside
          i += 2;
          continue;
        }
        if (body.length === 2) {
          out += '.*';
          i += 2;
          continue;
        }
        out += '[^/]*'; // other ** runs behave like *
        i += 2;
        continue;
      }
      out += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '/') {
      if (body.slice(i, i + 4) === '/**/') {
        out += '/(?:[^/]+/)*';
        i += 4;
        continue;
      }
      out += '/';
      i += 1;
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    if (ch === '\\' && i + 1 < body.length) {
      out += escapeRegexChar(body[i + 1]); // \# is a literal #
      i += 2;
      continue;
    }
    out += escapeRegexChar(ch); // [ ] are literal on GitHub
    i += 1;
  }
  return new RegExp(out + '$');
}

interface CompiledPattern {
  body: string;
  anchored: boolean;
  dirOnly: boolean;
  regex: RegExp;
}

function compilePattern(pattern: string): CompiledPattern {
  let body = pattern;
  const dirOnly = body.endsWith('/') && body.length > 1;
  if (dirOnly) {
    body = body.slice(0, -1);
  }
  let anchored = false;
  if (body.startsWith('/')) {
    anchored = true;
    body = body.slice(1);
  } else if (body.includes('/')) {
    // A slash anywhere but the end anchors to the root, as in
    // gitignore; `**/foo` still matches at any level via `**/`.
    anchored = true;
  }
  return { body, anchored, dirOnly, regex: codeownersGlobToRegex(body) };
}

function patternMatches(
  compiled: CompiledPattern,
  path: string,
  isDir: boolean,
): boolean {
  if (!compiled.body) {
    return false;
  }
  const segments = path.split('/');
  if (compiled.anchored) {
    // A match on a leading prefix owns everything under it:
    // `/docs/` and `docs/*` own the contents too.
    for (let end = 1; end <= segments.length; end++) {
      if (!compiled.regex.test(segments.slice(0, end).join('/'))) {
        continue;
      }
      if (end < segments.length) {
        return true;
      }
      return !compiled.dirOnly || isDir;
    }
    return false;
  }
  // No slash: matches a name at any level; matching a directory
  // name owns everything under that directory.
  for (let at = 0; at < segments.length; at++) {
    if (!compiled.regex.test(segments[at])) {
      continue;
    }
    if (at < segments.length - 1) {
      return true;
    }
    return !compiled.dirOnly || isDir;
  }
  return false;
}

/**
 * The rule that owns `path` (repository-relative, `/`-separated),
 * or undefined. Last matching pattern wins, per GitHub.
 */
export function matchCodeowners(
  file: CodeownersFile,
  path: string,
  isDir = false,
): CodeownersRule | undefined {
  let rel = path
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\//, '');
  if (rel.endsWith('/')) {
    isDir = true;
    rel = rel.slice(0, -1);
  }
  if (!rel) {
    return undefined;
  }
  let winner: CodeownersRule | undefined;
  for (const rule of file.rules) {
    if (patternMatches(compilePattern(rule.pattern), rel, isDir)) {
      winner = rule;
    }
  }
  return winner;
}

// --- Discovery candidates -------------------------------------------------

/**
 * Candidate CODEOWNERS locations, best first. GitHub reads
 * `.github/CODEOWNERS`, then `CODEOWNERS` at the root, then
 * `docs/CODEOWNERS`. Walking up from the active file's folder to
 * the workspace root finds a nested repository's file beside the
 * file being asked about; the nearest folder wins, and within a
 * folder GitHub's priority order applies. Paths are
 * workspace-relative.
 */
export function codeownersCandidates(activeRel?: string): string[] {
  const dirs: string[] = [];
  if (activeRel) {
    const parts = activeRel.replace(/\\/g, '/').split('/').slice(0, -1);
    for (let depth = parts.length; depth >= 0; depth--) {
      dirs.push(parts.slice(0, depth).join('/'));
    }
  } else {
    dirs.push('');
  }
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const dir of dirs) {
    const prefix = dir ? `${dir}/` : '';
    for (const candidate of [
      `${prefix}.github/CODEOWNERS`,
      `${prefix}CODEOWNERS`,
      `${prefix}docs/CODEOWNERS`,
    ]) {
      if (!seen.has(candidate)) {
        seen.add(candidate);
        candidates.push(candidate);
      }
    }
  }
  return candidates;
}

/**
 * Repository root (workspace-relative, "" for the workspace root)
 * that a found CODEOWNERS path belongs to: `.github/` and `docs/`
 * files belong to their parent folder.
 */
export function codeownersRoot(source: string): string {
  const parts = source.split('/');
  parts.pop(); // CODEOWNERS
  if (parts[parts.length - 1] === '.github' || parts[parts.length - 1] === 'docs') {
    parts.pop();
  }
  return parts.join('/');
}

// --- Spoken formats ---------------------------------------------------------

const OWNER_CAP = 12;

function joinOwners(owners: string[], language: CodeownersLanguage): string {
  if (owners.length <= 1) {
    return owners.join('');
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${owners.slice(0, -1).join(', ')} ${and} ${owners[owners.length - 1]}`;
}

function notes(file: CodeownersFile, language: CodeownersLanguage): string {
  let out = '';
  if (file.negations.length > 0) {
    const lines = file.negations
      .slice(0, 3)
      .map((n) => n.line)
      .join(', ');
    out +=
      language === 'hi'
        ? ` ध्यान दें: line ${lines} पर ! वाला pattern है — GitHub CODEOWNERS में negation नहीं चलता, इसलिए मैंने उसे लागू नहीं किया।`
        : ` Note: line ${lines} uses a ! pattern — GitHub CODEOWNERS does not support negation, so I did not apply it.`;
  }
  if (file.invalid.length > 0) {
    const lines = file.invalid
      .slice(0, 3)
      .map((n) => n.line)
      .join(', ');
    out +=
      language === 'hi'
        ? ` ${file.invalid.length} invalid line हैं (line ${lines}), जैसे बिना owner वाला pattern; GitHub उन्हें नज़रअंदाज़ करता है।`
        : ` ${file.invalid.length} invalid ${file.invalid.length === 1 ? 'line' : 'lines'} (line ${lines}), such as a pattern with no owner; GitHub ignores those.`;
  }
  return out;
}

export function formatWhoOwns(
  filePath: string,
  source: string,
  file: CodeownersFile,
  rule: CodeownersRule | undefined,
  language: CodeownersLanguage = 'en',
): string {
  const readOnly =
    language === 'hi'
      ? ' यह सिर्फ़ पढ़कर बताया है; मैंने कुछ बदला नहीं।'
      : ' Read-only: I only read the CODEOWNERS file.';
  if (!rule) {
    return (
      (language === 'hi'
        ? `${filePath} से कोई owner rule match नहीं करता, ${source} में। GitHub इस file के लिए कोई code-owner review नहीं माँगेगा।`
        : `No owner rule matches ${filePath} in ${source}, so GitHub would request no code-owner review for it.`) +
      notes(file, language) +
      readOnly
    );
  }
  if (rule.owners.length === 0) {
    return (
      (language === 'hi'
        ? `${filePath} pattern "${rule.pattern}" से match करता है (${source} line ${rule.line}), लेकिन उस GitLab section में owners optional हैं और कोई owner लिखा नहीं है।`
        : `${filePath} matches pattern "${rule.pattern}" in ${source} line ${rule.line}, but that GitLab section makes owners optional and none are listed.`) +
      notes(file, language) +
      readOnly
    );
  }
  return (
    (language === 'hi'
      ? `${filePath} के owner हैं ${joinOwners(rule.owners, language)} — pattern "${rule.pattern}", ${source} line ${rule.line}।`
      : `${filePath} is owned by ${joinOwners(rule.owners, language)}, per pattern "${rule.pattern}" in ${source} line ${rule.line}.`) +
    notes(file, language) +
    readOnly
  );
}

export interface OwnerCount {
  owner: string;
  rules: number;
}

export function distinctOwners(file: CodeownersFile): OwnerCount[] {
  const counts = new Map<string, number>();
  for (const rule of file.rules) {
    for (const owner of new Set(rule.owners)) {
      counts.set(owner, (counts.get(owner) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([owner, rules]) => ({ owner, rules }))
    .sort((a, b) => b.rules - a.rules || a.owner.localeCompare(b.owner));
}

export function formatListOwners(
  source: string,
  file: CodeownersFile,
  language: CodeownersLanguage = 'en',
): string {
  const owners = distinctOwners(file);
  const readOnly =
    language === 'hi'
      ? ' यह सिर्फ़ पढ़कर बताया है; मैंने कुछ बदला नहीं।'
      : ' Read-only: I only read the CODEOWNERS file.';
  if (owners.length === 0) {
    return (
      (language === 'hi'
        ? `${source} में कोई owner नहीं मिला — ${file.rules.length} rule हैं।`
        : `No owners are listed in ${source} — it has ${file.rules.length} ${file.rules.length === 1 ? 'rule' : 'rules'}.`) +
      notes(file, language) +
      readOnly
    );
  }
  const shown = owners.slice(0, OWNER_CAP);
  const list = shown
    .map(
      (entry) =>
        `${entry.owner} (${entry.rules} ${language === 'hi' ? 'rule' : entry.rules === 1 ? 'rule' : 'rules'})`,
    )
    .join(', ');
  const rest = owners.length - shown.length;
  const more =
    rest > 0
      ? language === 'hi'
        ? `, और ${rest} और`
        : `, and ${rest} more`
      : '';
  return (
    (language === 'hi'
      ? `${source} में ${owners.length} अलग owner हैं, ${file.rules.length} rule में: ${list}${more}।`
      : `${source} lists ${owners.length} distinct ${owners.length === 1 ? 'owner' : 'owners'} across ${file.rules.length} ${file.rules.length === 1 ? 'rule' : 'rules'}: ${list}${more}.`) +
    notes(file, language) +
    readOnly
  );
}

export function formatExplainCodeowners(
  source: string,
  file: CodeownersFile,
  language: CodeownersLanguage = 'en',
): string {
  const owners = distinctOwners(file);
  const readOnly =
    language === 'hi'
      ? ' यह सिर्फ़ पढ़कर बताया है; मैंने कुछ बदला नहीं।'
      : ' Read-only: I only read the CODEOWNERS file.';
  let sections = '';
  if (file.sections.length > 0) {
    const names = file.sections
      .slice(0, 6)
      .map(
        (section) =>
          `${section.name}${section.optional ? (language === 'hi' ? ' (owners optional)' : ' (owners optional)') : ''}`,
      )
      .join(', ');
    const rest = file.sections.length - Math.min(6, file.sections.length);
    sections =
      language === 'hi'
        ? ` इसमें ${file.sections.length} GitLab section हैं: ${names}${rest > 0 ? `, और ${rest} और` : ''}।`
        : ` It has ${file.sections.length} GitLab ${file.sections.length === 1 ? 'section' : 'sections'}: ${names}${rest > 0 ? `, and ${rest} more` : ''}.`;
  }
  return (
    (language === 'hi'
      ? `${source} में ${file.rules.length} owner rule हैं और ${owners.length} अलग owner हैं। आख़िरी match करने वाला pattern जीतता है।`
      : `${source} has ${file.rules.length} owner ${file.rules.length === 1 ? 'rule' : 'rules'} and ${owners.length} distinct ${owners.length === 1 ? 'owner' : 'owners'}. The last matching pattern wins.`) +
    sections +
    notes(file, language) +
    readOnly
  );
}

export function formatNoCodeowners(
  language: CodeownersLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई CODEOWNERS file नहीं मिली — मैंने .github/CODEOWNERS, root की CODEOWNERS और docs/CODEOWNERS देखीं, खुली file से ऊपर तक।'
    : 'No CODEOWNERS file found — I checked .github/CODEOWNERS, CODEOWNERS at the root, and docs/CODEOWNERS, walking up from the open file.';
}

export function formatCodeownersTooLarge(
  source: string,
  language: CodeownersLanguage = 'en',
): string {
  return language === 'hi'
    ? `${source} 1 megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा। GitHub भी इतनी बड़ी CODEOWNERS file को नज़रअंदाज़ कर देता है।`
    : `${source} is larger than 1 megabyte, so I did not read it. GitHub ignores a CODEOWNERS file that large too.`;
}

export function formatCodeownersNoWorkspace(
  language: CodeownersLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace खुला नहीं है, इसलिए CODEOWNERS file नहीं ढूँढ सकता।'
    : 'No workspace is open, so I cannot look for a CODEOWNERS file.';
}

export function formatCodeownersNoEditor(
  language: CodeownersLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है। पहले file खोलिए, फिर पूछिए कि उसका owner कौन है।'
    : 'No file is open. Open a file first, then ask who owns it.';
}

export function formatCodeownersOutsideWorkspace(
  language: CodeownersLanguage = 'en',
): string {
  return language === 'hi'
    ? 'खुली file इस workspace के बाहर है, इसलिए CODEOWNERS से उसका owner नहीं बता सकता।'
    : 'The open file is outside this workspace, so CODEOWNERS cannot say who owns it.';
}
