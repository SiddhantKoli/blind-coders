/**
 * GitHub issue / pull request template reader — pure TypeScript,
 * no VS Code dependency.
 *
 * Parses the templates a repository asks contributors to fill in
 * (read-only, offline) so a blind contributor can hear what will
 * be asked before filing: YAML issue forms in
 * `.github/ISSUE_TEMPLATE/`, markdown issue templates (the same
 * folder, or a legacy single `ISSUE_TEMPLATE.md`), the folder's
 * `config.yml` (blank issues on/off, contact links), and pull
 * request templates (single file or `PULL_REQUEST_TEMPLATE/`
 * folder).
 *
 * The YAML reading is deliberately focused, like the other
 * readers: maps, lists, plain/quoted scalars, flow lists and
 * block scalars — the shapes issue forms actually use. It is
 * not a general YAML parser. Anchors, tags and flow maps are
 * reported as values that could not be read, never invented; a
 * form whose structure cannot be read at all is named
 * unreadable while the other templates still list. Nothing is
 * ever submitted.
 */

export type IssueTemplateLanguage = 'en' | 'hi';

export interface IssueFormField {
  /** `type:` as written: input, textarea, dropdown, checkboxes,
   * markdown, or anything else the form claims. */
  type: string;
  id?: string;
  label?: string;
  description?: string;
  placeholder?: string;
  /** Guidance text of a markdown field (`attributes.value`). */
  value?: string;
  required: boolean;
  /** Dropdown options, or checkbox labels. */
  options: { label: string; required?: boolean }[];
  /** Dropdown `multiple: true`. */
  multiple?: boolean;
  /** Attribute keys whose values could not be read. */
  unreadable: string[];
}

export interface IssueTemplate {
  /** Workspace-relative path the template was read from. */
  source: string;
  kind: 'form' | 'markdown';
  /** Form `name:`, frontmatter `name:`, or the file name spoken. */
  name: string;
  /** Form `description:` or frontmatter `about:`. */
  about?: string;
  labels: string[];
  /** YAML form fields, in order (kind 'form'). */
  fields: IssueFormField[];
  /** Markdown headings, in order (kind 'markdown'). */
  headings: string[];
  /** Markdown checklist items, in order. */
  checklist: string[];
  /** Set when the file could not be read as a template at all. */
  unreadable?: 'malformed' | 'too-large';
  /** Top-level keys whose values could not be read. */
  unreadableValues: string[];
}

export interface IssueTemplateConfig {
  source: string;
  /** `blank_issues_enabled:` when stated readably. */
  blankIssuesEnabled?: boolean;
  contactLinks: { name: string; about?: string }[];
  unreadable?: 'malformed' | 'too-large';
  unreadableValues: string[];
}

export interface IssueTemplateSet {
  templates: IssueTemplate[];
  config?: IssueTemplateConfig;
  /** Templates found beyond the read cap, counted not read. */
  truncated: number;
}

export interface PullRequestTemplate {
  source: string;
  name: string;
  headings: string[];
  checklist: string[];
  unreadable?: 'too-large';
}

export interface PullRequestTemplateSet {
  templates: PullRequestTemplate[];
  truncated: number;
}

// --- Focused YAML reading ---------------------------------------------------
//
// Maps, lists, scalars, flow lists, block scalars. Anything
// fancier (anchors, aliases, tags, flow maps) becomes an
// UNREADABLE sentinel so callers can say so instead of guessing.
// Structural nonsense (tab indentation, a line that fits no
// map or list, an unclosed quote) throws YamlMalformed.

const UNREADABLE = Symbol('unreadable-yaml-value');

type YamlValue =
  | string
  | number
  | boolean
  | null
  | YamlValue[]
  | { [key: string]: YamlValue }
  | typeof UNREADABLE;

class YamlMalformed extends Error {}

interface YamlLine {
  indent: number;
  /** Text after the indentation, trailing space trimmed. */
  text: string;
  /** The raw line, for block scalars. */
  raw: string;
}

function yamlLines(text: string): YamlLine[] {
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((raw) => {
      const indentText = /^[ ]*/.exec(raw)?.[0] ?? '';
      if (/^\s*\t/.test(raw) && raw.trim()) {
        // Tab indentation is invalid YAML; never guess at it.
        throw new YamlMalformed('tab indentation');
      }
      return {
        indent: indentText.length,
        text: raw.slice(indentText.length).replace(/\s+$/, ''),
        raw,
      };
    });
}

function isBlankOrComment(line: YamlLine): boolean {
  return !line.text || line.text.startsWith('#');
}

class YamlReader {
  private at = 0;

  constructor(private readonly lines: YamlLine[]) {}

  /** Next structural line, skipping blanks and comments. */
  private peek(): YamlLine | undefined {
    let i = this.at;
    while (i < this.lines.length && isBlankOrComment(this.lines[i])) {
      i += 1;
    }
    return this.lines[i];
  }

  private take(): YamlLine {
    while (
      this.at < this.lines.length &&
      isBlankOrComment(this.lines[this.at])
    ) {
      this.at += 1;
    }
    const line = this.lines[this.at];
    this.at += 1;
    return line;
  }

  read(): YamlValue {
    const first = this.peek();
    if (!first) {
      return null;
    }
    if (first.text === '---') {
      this.take();
      const next = this.peek();
      if (!next) {
        return null;
      }
      return this.readNode(next.indent);
    }
    const value = this.readNode(first.indent);
    const rest = this.peek();
    if (rest && rest.text !== '...') {
      throw new YamlMalformed(`unexpected line: ${rest.text}`);
    }
    return value;
  }

  private readNode(indent: number): YamlValue {
    const line = this.peek();
    if (!line || line.indent < indent) {
      return null;
    }
    if (line.text === '-' || line.text.startsWith('- ')) {
      return this.readList(line.indent);
    }
    if (splitKey(line.text)) {
      return this.readMap(line.indent);
    }
    // A lone scalar document (or a stray line): read it as one
    // scalar; callers expecting a map will call it malformed.
    this.take();
    return parseScalar(line.text);
  }

  private readMap(indent: number): { [key: string]: YamlValue } {
    const map: { [key: string]: YamlValue } = {};
    for (;;) {
      const line = this.peek();
      if (!line || line.indent !== indent) {
        break;
      }
      const split = splitKey(line.text);
      if (!split) {
        break;
      }
      this.take();
      const [key, inline] = split;
      if (key in map) {
        throw new YamlMalformed(`duplicate key: ${key}`);
      }
      map[key] = this.readValue(indent, inline);
    }
    return map;
  }

  /** The value after `key:` — inline, block scalar, or nested. */
  private readValue(indent: number, inline: string): YamlValue {
    if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(inline)) {
      return this.readBlockScalar(indent, inline.startsWith('>'));
    }
    if (inline) {
      return parseScalar(inline);
    }
    const next = this.peek();
    if (!next) {
      return null;
    }
    if (next.indent > indent) {
      return this.readNode(next.indent);
    }
    // YAML allows a sequence at the same indent as its key.
    if (
      next.indent === indent &&
      (next.text === '-' || next.text.startsWith('- '))
    ) {
      return this.readList(indent);
    }
    return null;
  }

  private readBlockScalar(parentIndent: number, folded: boolean): string {
    const collected: string[] = [];
    let blockIndent: number | undefined;
    while (this.at < this.lines.length) {
      const line = this.lines[this.at];
      if (!line.text) {
        // Blank lines may belong to the block; keep them only
        // if a deeper line follows (trimmed at the end anyway).
        collected.push('');
        this.at += 1;
        continue;
      }
      if (line.indent <= parentIndent) {
        break;
      }
      blockIndent ??= line.indent;
      collected.push(line.raw.slice(Math.min(blockIndent, line.indent)));
      this.at += 1;
    }
    while (collected.length && collected[collected.length - 1] === '') {
      collected.pop();
    }
    return folded
      ? collected.join(' ').replace(/\s+/g, ' ').trim()
      : collected.join('\n').trim();
  }

  private readList(indent: number): YamlValue[] {
    const list: YamlValue[] = [];
    for (;;) {
      const line = this.peek();
      if (
        !line ||
        line.indent !== indent ||
        !(line.text === '-' || line.text.startsWith('- '))
      ) {
        break;
      }
      this.take();
      const rest = line.text === '-' ? '' : line.text.slice(2).trim();
      if (!rest) {
        const next = this.peek();
        list.push(
          next && next.indent > indent ? this.readNode(next.indent) : null,
        );
        continue;
      }
      if (splitKey(rest)) {
        // `- key: value` opens a map whose other keys sit at
        // indent + 2. Re-inject the first key at that indent
        // and read the map normally.
        this.lines.splice(this.at, 0, {
          indent: indent + 2,
          text: rest,
          raw: `${' '.repeat(indent + 2)}${rest}`,
        });
        list.push(this.readMap(indent + 2));
        continue;
      }
      if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(rest)) {
        list.push(this.readBlockScalar(indent, rest.startsWith('>')));
        continue;
      }
      list.push(parseScalar(rest));
    }
    return list;
  }
}

/** `key: rest` / `key:` — keys are the plain words forms use. */
function splitKey(text: string): [string, string] | undefined {
  const match = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(text);
  if (!match) {
    return undefined;
  }
  return [match[1], (match[2] ?? '').trim()];
}

function parseScalar(raw: string): YamlValue {
  const text = raw.trim();
  if (
    text.startsWith('{') ||
    text.startsWith('&') ||
    text.startsWith('*') ||
    text.startsWith('!') ||
    text.startsWith('%')
  ) {
    // Flow maps, anchors, aliases, tags: said, not guessed.
    return UNREADABLE;
  }
  if (text.startsWith('[')) {
    if (!text.endsWith(']')) {
      throw new YamlMalformed('unclosed flow list');
    }
    const inner = text.slice(1, -1).trim();
    if (!inner) {
      return [];
    }
    return splitFlow(inner).map((part) => parseScalar(part));
  }
  if (text.startsWith('"')) {
    const match = /^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(text);
    if (!match) {
      throw new YamlMalformed('unclosed double quote');
    }
    return match[1].replace(/\\(.)/g, (_all, ch: string) =>
      ch === 'n' ? '\n' : ch === 't' ? '\t' : ch,
    );
  }
  if (text.startsWith("'")) {
    const match = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(text);
    if (!match) {
      throw new YamlMalformed('unclosed single quote');
    }
    return match[1].replace(/''/g, "'");
  }
  const plain = text.replace(/\s+#.*$/, '').trim();
  if (/^(?:true|false)$/i.test(plain)) {
    return plain.toLowerCase() === 'true';
  }
  if (/^(?:null|~)$/i.test(plain) || plain === '') {
    return null;
  }
  // Numbers stay strings: a dropdown option "1.0" must be
  // spoken as written, not as the number 1.
  return plain;
}

function splitFlow(inner: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | undefined;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      current += ch;
      if (ch === quote && inner[i - 1] !== '\\') {
        quote = undefined;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (quote) {
    throw new YamlMalformed('unclosed quote in flow list');
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

/** Parse focused YAML. Throws YamlMalformed on structural nonsense. */
function parseFocusedYaml(text: string): YamlValue {
  return new YamlReader(yamlLines(text)).read();
}

function asMap(
  value: YamlValue | undefined,
): { [key: string]: YamlValue } | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as { [key: string]: YamlValue })
    : undefined;
}

function asString(value: YamlValue | undefined): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

/** Labels/assignees: flow list, block list, or comma string. */
function asStringList(
  value: YamlValue | undefined,
): string[] | undefined {
  if (value === undefined || value === null) {
    return [];
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    const out: string[] = [];
    for (const item of value) {
      const text = asString(item);
      if (text === undefined) {
        return undefined;
      }
      out.push(text);
    }
    return out;
  }
  return undefined;
}

// --- Names ------------------------------------------------------------------

/** `bug_report.yml` spoken as "bug report"; `ISSUE_TEMPLATE.md`
 * as "issue template". */
export function templateFileName(source: string): string {
  const base = source.split('/').pop() ?? source;
  const stem = base.replace(/\.(?:ya?ml|md|markdown)$/i, '');
  return stem.replace(/[-_]+/g, ' ').trim().toLowerCase() || base;
}

/** Lowercase, punctuation dropped, spaces collapsed — the
 * comparison form for "the bug report template". */
export function normalizeTemplateName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Templates whose normalized name (or file name) contains the
 * normalized query. Loosely-but-exactly: "bug" finds
 * "Bug Report", but nothing fuzzy is invented, and several
 * matches are returned so the caller can ask instead of guess.
 */
export function matchIssueTemplates(
  templates: IssueTemplate[],
  query: string,
): IssueTemplate[] {
  const wanted = normalizeTemplateName(query);
  if (!wanted) {
    return [];
  }
  return templates.filter(
    (template) =>
      normalizeTemplateName(template.name).includes(wanted) ||
      normalizeTemplateName(templateFileName(template.source)).includes(
        wanted,
      ),
  );
}

// --- Issue forms --------------------------------------------------------------

function parseFormField(item: YamlValue): IssueFormField | undefined {
  const map = asMap(item);
  if (!map) {
    return undefined;
  }
  const type = asString(map.type);
  if (!type) {
    return undefined;
  }
  const field: IssueFormField = {
    type,
    id: asString(map.id),
    required: false,
    options: [],
    unreadable: [],
  };
  const attributes = asMap(map.attributes);
  if (map.attributes !== undefined && !attributes) {
    field.unreadable.push('attributes');
  }
  if (attributes) {
    for (const key of ['label', 'description', 'placeholder', 'value']) {
      if (attributes[key] === undefined) {
        continue;
      }
      const text = asString(attributes[key]);
      if (text === undefined) {
        field.unreadable.push(key);
      } else if (key === 'label') {
        field.label = text;
      } else if (key === 'description') {
        field.description = text;
      } else if (key === 'placeholder') {
        field.placeholder = text;
      } else {
        field.value = text;
      }
    }
    if (typeof attributes.multiple === 'boolean') {
      field.multiple = attributes.multiple;
    } else if (attributes.multiple !== undefined) {
      field.unreadable.push('multiple');
    }
    if (attributes.options !== undefined) {
      if (!Array.isArray(attributes.options)) {
        field.unreadable.push('options');
      } else {
        for (const option of attributes.options) {
          const optionMap = asMap(option);
          if (optionMap) {
            const label = asString(optionMap.label);
            if (label === undefined) {
              field.unreadable.push('options');
            } else {
              field.options.push({
                label,
                required:
                  typeof optionMap.required === 'boolean'
                    ? optionMap.required
                    : undefined,
              });
            }
          } else {
            const label = asString(option);
            if (label === undefined) {
              field.unreadable.push('options');
            } else {
              field.options.push({ label });
            }
          }
        }
      }
    }
  }
  const validations = asMap(map.validations);
  if (validations && typeof validations.required === 'boolean') {
    field.required = validations.required;
  } else if (validations && validations.required !== undefined) {
    field.unreadable.push('required');
  }
  return field;
}

/**
 * Parse one YAML issue form. A form GitHub itself would reject
 * (no readable `name:` or no `body:` fields) is returned named
 * unreadable, never half-invented.
 */
export function parseIssueForm(
  source: string,
  text: string,
): IssueTemplate {
  const fallback: IssueTemplate = {
    source,
    kind: 'form',
    name: templateFileName(source),
    labels: [],
    fields: [],
    headings: [],
    checklist: [],
    unreadableValues: [],
  };
  let parsed: YamlValue;
  try {
    parsed = parseFocusedYaml(text);
  } catch {
    return { ...fallback, unreadable: 'malformed' };
  }
  const map = asMap(parsed);
  const name = map ? asString(map.name) : undefined;
  if (!map || !name || !Array.isArray(map.body)) {
    return { ...fallback, unreadable: 'malformed' };
  }
  const fields: IssueFormField[] = [];
  for (const item of map.body) {
    const field = parseFormField(item);
    if (!field) {
      return { ...fallback, name, unreadable: 'malformed' };
    }
    fields.push(field);
  }
  if (fields.length === 0) {
    return { ...fallback, name, unreadable: 'malformed' };
  }
  const unreadableValues: string[] = [];
  const about = asString(map.description);
  if (map.description !== undefined && about === undefined) {
    unreadableValues.push('description');
  }
  const labels = asStringList(map.labels);
  if (labels === undefined) {
    unreadableValues.push('labels');
  }
  return {
    ...fallback,
    name,
    about,
    labels: labels ?? [],
    fields,
    unreadableValues,
  };
}

/** Parse `.github/ISSUE_TEMPLATE/config.yml`. */
export function parseIssueTemplateConfig(
  source: string,
  text: string,
): IssueTemplateConfig {
  const fallback: IssueTemplateConfig = {
    source,
    contactLinks: [],
    unreadableValues: [],
  };
  let parsed: YamlValue;
  try {
    parsed = parseFocusedYaml(text);
  } catch {
    return { ...fallback, unreadable: 'malformed' };
  }
  const map = asMap(parsed);
  if (!map) {
    return { ...fallback, unreadable: 'malformed' };
  }
  const config: IssueTemplateConfig = { ...fallback };
  if (typeof map.blank_issues_enabled === 'boolean') {
    config.blankIssuesEnabled = map.blank_issues_enabled;
  } else if (map.blank_issues_enabled !== undefined) {
    config.unreadableValues.push('blank_issues_enabled');
  }
  if (map.contact_links !== undefined) {
    if (!Array.isArray(map.contact_links)) {
      config.unreadableValues.push('contact_links');
    } else {
      for (const item of map.contact_links) {
        const link = asMap(item);
        const name = link ? asString(link.name) : undefined;
        if (!link || !name) {
          config.unreadableValues.push('contact_links');
          continue;
        }
        config.contactLinks.push({
          name,
          about: asString(link.about),
        });
      }
    }
  }
  return config;
}

// --- Markdown templates -------------------------------------------------------

function spokenMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface MarkdownTemplateParts {
  headings: string[];
  checklist: string[];
}

/** Headings and checklist items outside code fences, in order. */
export function parseMarkdownTemplate(text: string): MarkdownTemplateParts {
  const headings: string[] = [];
  const checklist: string[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let fence: string | undefined;
  let previous = '';
  for (const line of lines) {
    const fenceMatch = /^\s*(```+|~~~+)/.exec(line);
    if (fenceMatch) {
      if (!fence) {
        fence = fenceMatch[1][0];
      } else if (line.trimStart().startsWith(fence)) {
        fence = undefined;
      }
      previous = '';
      continue;
    }
    if (fence) {
      continue;
    }
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const spoken = spokenMarkdown(heading[1]);
      if (spoken) {
        headings.push(spoken);
      }
      previous = '';
      continue;
    }
    // Setext heading: text underlined with === or ---. A ---
    // after a blank line is a rule, not a heading.
    if (/^(?:=+|-+)\s*$/.test(line) && previous) {
      const spoken = spokenMarkdown(previous);
      if (spoken && !/^[-*+]\s/.test(previous)) {
        headings.push(spoken);
      }
      previous = '';
      continue;
    }
    const check = /^\s*[-*+]\s+\[[ xX]\]\s+(.+)$/.exec(line);
    if (check) {
      const spoken = spokenMarkdown(check[1]);
      if (spoken) {
        checklist.push(spoken);
      }
    }
    previous = line.trim() ? line.trim() : '';
  }
  return { headings, checklist };
}

/** Split `---` frontmatter off a markdown template. */
function splitFrontmatter(text: string): {
  frontmatter?: string;
  body: string;
} {
  const clean = text.replace(/^\uFEFF/, '');
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(
    clean,
  );
  if (!match) {
    return { body: clean };
  }
  return { frontmatter: match[1], body: clean.slice(match[0].length) };
}

/** Parse one markdown issue template (frontmatter + headings). */
export function parseMarkdownIssueTemplate(
  source: string,
  text: string,
): IssueTemplate {
  const { frontmatter, body } = splitFrontmatter(text);
  const { headings, checklist } = parseMarkdownTemplate(body);
  const template: IssueTemplate = {
    source,
    kind: 'markdown',
    name: templateFileName(source),
    labels: [],
    fields: [],
    headings,
    checklist,
    unreadableValues: [],
  };
  if (frontmatter === undefined) {
    return template;
  }
  let parsed: YamlValue;
  try {
    parsed = parseFocusedYaml(frontmatter);
  } catch {
    // The headings are still readable; only the frontmatter is
    // named as unreadable, never guessed at.
    template.unreadableValues.push('frontmatter');
    return template;
  }
  const map = asMap(parsed);
  if (!map) {
    template.unreadableValues.push('frontmatter');
    return template;
  }
  const name = asString(map.name);
  if (name) {
    template.name = name;
  } else if (map.name !== undefined) {
    template.unreadableValues.push('name');
  }
  const about = asString(map.about) ?? asString(map.description);
  if (about) {
    template.about = about;
  } else if (map.about !== undefined || map.description !== undefined) {
    template.unreadableValues.push('about');
  }
  const labels = asStringList(map.labels);
  if (labels === undefined) {
    template.unreadableValues.push('labels');
  } else {
    template.labels = labels;
  }
  return template;
}

/** Parse one markdown pull request template. */
export function parsePullRequestTemplate(
  source: string,
  text: string,
): PullRequestTemplate {
  const { frontmatter, body } = splitFrontmatter(text);
  const { headings, checklist } = parseMarkdownTemplate(body);
  let name = templateFileName(source);
  if (frontmatter !== undefined) {
    try {
      const map = asMap(parseFocusedYaml(frontmatter));
      const frontName = map ? asString(map.name) : undefined;
      if (frontName) {
        name = frontName;
      }
    } catch {
      // Headings still speak; the name stays the file name.
    }
  }
  return { source, name, headings, checklist };
}

// --- Discovery candidates -----------------------------------------------------

/**
 * Ancestor folders of the active file, nearest first, ending at
 * the workspace root (""). Walking up finds a nested
 * repository's templates beside the file being asked about;
 * the nearest folder that has templates wins.
 */
export function templateAncestorDirs(activeRel?: string): string[] {
  if (!activeRel) {
    return [''];
  }
  const parts = activeRel.replace(/\\/g, '/').split('/').slice(0, -1);
  const dirs: string[] = [];
  for (let depth = parts.length; depth >= 0; depth--) {
    dirs.push(parts.slice(0, depth).join('/'));
  }
  return dirs;
}

function prefixOf(dir: string): string {
  return dir ? `${dir}/` : '';
}

/** The issue-template folder GitHub reads, for one repo root. */
export function issueTemplateDir(dir: string): string {
  return `${prefixOf(dir)}.github/ISSUE_TEMPLATE`;
}

/**
 * Legacy single-file issue template locations for one repo
 * root, best first. Lowercase spellings are checked too;
 * the handler reads only the first spelling that exists.
 */
export function legacyIssueTemplateFiles(dir: string): string[] {
  const prefix = prefixOf(dir);
  return [
    `${prefix}.github/ISSUE_TEMPLATE.md`,
    `${prefix}.github/issue_template.md`,
    `${prefix}ISSUE_TEMPLATE.md`,
    `${prefix}issue_template.md`,
    `${prefix}docs/ISSUE_TEMPLATE.md`,
    `${prefix}docs/issue_template.md`,
  ];
}

/** The pull-request-template folder, for one repo root. */
export function pullRequestTemplateDir(dir: string): string {
  return `${prefixOf(dir)}.github/PULL_REQUEST_TEMPLATE`;
}

/** Single-file pull request template locations, best first. */
export function pullRequestTemplateFiles(dir: string): string[] {
  const prefix = prefixOf(dir);
  return [
    `${prefix}.github/PULL_REQUEST_TEMPLATE.md`,
    `${prefix}.github/pull_request_template.md`,
    `${prefix}PULL_REQUEST_TEMPLATE.md`,
    `${prefix}pull_request_template.md`,
    `${prefix}docs/PULL_REQUEST_TEMPLATE.md`,
    `${prefix}docs/pull_request_template.md`,
  ];
}

// --- Spoken formats -----------------------------------------------------------

const TEMPLATE_CAP = 10;
const FIELD_CAP = 15;
const OPTION_CAP = 8;
const LABEL_CAP = 6;
const HEADING_CAP = 12;
const CHECKLIST_CAP = 12;
const CONTACT_CAP = 6;

function cap(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

function readOnlyNote(language: IssueTemplateLanguage): string {
  return language === 'hi'
    ? ' यह सिर्फ़ पढ़कर बताया है; मैंने कुछ submit नहीं किया।'
    : ' Read-only: I only read the template files and submitted nothing.';
}

function unreadableNote(
  template: IssueTemplate,
  language: IssueTemplateLanguage,
): string {
  if (template.unreadable === 'too-large') {
    return language === 'hi'
      ? `${template.source} 1 megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
      : `${template.source} is larger than 1 megabyte, so I did not read it.`;
  }
  return language === 'hi'
    ? `${template.source} को issue form की तरह नहीं पढ़ सका, इसलिए वह क्या माँगता है, यह नहीं बता सकता।`
    : `${template.source} could not be read as an issue form, so I cannot say what it asks.`;
}

function configNote(
  set: IssueTemplateSet,
  language: IssueTemplateLanguage,
): string {
  const config = set.config;
  if (!config) {
    return language === 'hi'
      ? ' कोई config.yml नहीं मिली, इसलिए blank issue GitHub के default पर है: चालू।'
      : ' No config.yml was found, so blank issues stay at the GitHub default: enabled.';
  }
  if (config.unreadable) {
    return language === 'hi'
      ? ` ${config.source} नहीं पढ़ सका, इसलिए blank issue चालू है या नहीं, यह नहीं बता सकता।`
      : ` ${config.source} could not be read, so I cannot say whether blank issues are enabled.`;
  }
  let out = '';
  if (config.blankIssuesEnabled === false) {
    out +=
      language === 'hi'
        ? ' Blank issue बंद हैं, इसलिए template चुनना ज़रूरी है।'
        : ' Blank issues are disabled, so you must pick a template.';
  } else if (config.blankIssuesEnabled === true) {
    out +=
      language === 'hi'
        ? ' Blank issue चालू हैं, इसलिए बिना template के भी issue खोल सकते हैं।'
        : ' Blank issues are enabled, so you can also open an issue without a template.';
  } else {
    out +=
      language === 'hi'
        ? ' config.yml में blank issue की setting नहीं पढ़ सका।'
        : ' The config.yml blank-issues setting could not be read.';
  }
  if (config.contactLinks.length > 0) {
    const shown = config.contactLinks.slice(0, CONTACT_CAP);
    const list = shown
      .map(
        (link) =>
          `${link.name}${link.about ? ` — ${cap(link.about, 100)}` : ''}`,
      )
      .join('; ');
    const rest = config.contactLinks.length - shown.length;
    out +=
      language === 'hi'
        ? ` Contact link हैं: ${list}${rest > 0 ? `, और ${rest} और` : ''}।`
        : ` Contact links: ${list}${rest > 0 ? `, and ${rest} more` : ''}.`;
  }
  if (config.unreadableValues.includes('contact_links')) {
    out +=
      language === 'hi'
        ? ' कुछ contact link नहीं पढ़ सका।'
        : ' Some contact links could not be read.';
  }
  return out;
}

export function formatIssueTemplateList(
  set: IssueTemplateSet,
  language: IssueTemplateLanguage = 'en',
): string {
  const readable = set.templates.filter((t) => !t.unreadable);
  const unreadable = set.templates.filter((t) => t.unreadable);
  const shown = readable.slice(0, TEMPLATE_CAP);
  const items = shown.map((template, index) => {
    const about = template.about ? ` — ${cap(template.about, 160)}` : '';
    const labels =
      template.labels.length > 0
        ? language === 'hi'
          ? ` Label: ${template.labels.slice(0, LABEL_CAP).join(', ')}।`
          : ` Labels: ${template.labels.slice(0, LABEL_CAP).join(', ')}.`
        : '';
    const unreadableValues =
      template.unreadableValues.length > 0
        ? language === 'hi'
          ? ` (${template.unreadableValues.join(', ')} नहीं पढ़ सका)`
          : ` (${template.unreadableValues.join(', ')} could not be read)`
        : '';
    return `${index + 1}. ${template.name}${about}.${labels} (${template.source})${unreadableValues}`;
  });
  const rest = readable.length - shown.length + set.truncated;
  const more =
    rest > 0
      ? language === 'hi'
        ? ` और ${rest} template और हैं, जो मैंने नहीं पढ़े।`
        : ` And ${rest} more ${rest === 1 ? 'template' : 'templates'} I did not read.`
      : '';
  const bad = unreadable
    .map((template) => ` ${unreadableNote(template, language)}`)
    .join('');
  const head =
    readable.length === 0
      ? language === 'hi'
        ? 'इस repo में कोई पढ़ने योग्य issue template नहीं मिला।'
        : 'This repo has no readable issue templates.'
      : language === 'hi'
        ? `इस repo में ${readable.length} issue template हैं: ${items.join(' ')}`
        : `This repo has ${readable.length} issue ${readable.length === 1 ? 'template' : 'templates'}: ${items.join(' ')}`;
  return head + more + bad + configNote(set, language) + readOnlyNote(language);
}

function fieldTypeSpoken(
  field: IssueFormField,
  language: IssueTemplateLanguage,
): string {
  switch (field.type) {
    case 'input':
      return language === 'hi' ? 'एक line का input' : 'a one-line input';
    case 'textarea':
      return language === 'hi' ? 'एक बड़ा text box' : 'a text box';
    case 'dropdown':
      return language === 'hi' ? 'एक dropdown' : 'a dropdown';
    case 'checkboxes':
      return language === 'hi' ? 'checkbox' : 'checkboxes';
    default:
      return language === 'hi'
        ? `"${field.type}" type का field, जिसे मैं नहीं पहचानता`
        : `a field of type "${field.type}", which I do not recognise`;
  }
}

function formatFormFields(
  template: IssueTemplate,
  language: IssueTemplateLanguage,
): string {
  const shown = template.fields.slice(0, FIELD_CAP);
  const items = shown.map((field, index) => {
    if (field.type === 'markdown') {
      const guidance = field.value ? cap(field.value, 200) : '';
      return language === 'hi'
        ? `${index + 1}. मार्गदर्शन: ${guidance || 'कोई text नहीं पढ़ सका'}`
        : `${index + 1}. Guidance text: ${guidance || 'no text could be read'}`;
    }
    const label =
      field.label ??
      field.id ??
      (language === 'hi' ? 'बिना नाम वाला field' : 'unnamed field');
    const required = field.required
      ? language === 'hi'
        ? 'ज़रूरी'
        : 'required'
      : language === 'hi'
        ? 'वैकल्पिक'
        : 'optional';
    let item =
      language === 'hi'
        ? `${index + 1}. ${label} — ${fieldTypeSpoken(field, language)}, ${required}।`
        : `${index + 1}. ${label} — ${fieldTypeSpoken(field, language)}, ${required}.`;
    if (field.multiple) {
      item +=
        language === 'hi'
          ? ' एक से ज़्यादा चुन सकते हैं।'
          : ' You can pick more than one.';
    }
    if (field.options.length > 0) {
      const options = field.options
        .slice(0, OPTION_CAP)
        .map(
          (option) =>
            `${option.label}${option.required ? (language === 'hi' ? ' (ज़रूरी)' : ' (required)') : ''}`,
        )
        .join(', ');
      const rest = field.options.length - Math.min(OPTION_CAP, field.options.length);
      item +=
        language === 'hi'
          ? ` विकल्प: ${options}${rest > 0 ? `, और ${rest} और` : ''}।`
          : ` Options: ${options}${rest > 0 ? `, and ${rest} more` : ''}.`;
    }
    if (field.description) {
      item +=
        language === 'hi'
          ? ` विवरण: ${cap(field.description, 140)}`
          : ` Description: ${cap(field.description, 140)}`;
    }
    if (field.placeholder) {
      item +=
        language === 'hi'
          ? ` Placeholder: ${cap(field.placeholder, 140)}`
          : ` Placeholder: ${cap(field.placeholder, 140)}`;
    }
    if (field.unreadable.length > 0) {
      item +=
        language === 'hi'
          ? ` (${field.unreadable.join(', ')} नहीं पढ़ सका)`
          : ` (${field.unreadable.join(', ')} could not be read)`;
    }
    return item;
  });
  const rest = template.fields.length - shown.length;
  const more =
    rest > 0
      ? language === 'hi'
        ? ` और ${rest} field और हैं।`
        : ` And ${rest} more ${rest === 1 ? 'field' : 'fields'}.`
      : '';
  const asks = template.fields.filter((f) => f.type !== 'markdown').length;
  const head =
    language === 'hi'
      ? `${template.name} template (${template.source}) ${asks} चीज़ें माँगता है: `
      : `The ${template.name} template (${template.source}) asks ${asks} ${asks === 1 ? 'thing' : 'things'}: `;
  return head + items.join(' ') + more;
}

function formatMarkdownAsks(
  name: string,
  source: string,
  headings: string[],
  checklist: string[],
  language: IssueTemplateLanguage,
  headingCap = HEADING_CAP,
  checklistCap = CHECKLIST_CAP,
): string {
  let out =
    language === 'hi'
      ? `${name} template (${source})`
      : `The ${name} template (${source})`;
  if (headings.length > 0) {
    const shown = headings.slice(0, headingCap);
    const list = shown
      .map((heading, index) => `${index + 1}. ${cap(heading, 120)}`)
      .join(' ');
    const rest = headings.length - shown.length;
    out +=
      language === 'hi'
        ? ` इन heading के नीचे माँगता है: ${list}${rest > 0 ? ` और ${rest} heading और हैं।` : ''}`
        : ` asks under these headings: ${list}${rest > 0 ? ` And ${rest} more headings.` : ''}`;
  } else {
    out +=
      language === 'hi'
        ? ' में कोई heading नहीं है, इसलिए नाम वाले सवाल नहीं बता सकता।'
        : ' has no headings, so there are no named questions to list.';
  }
  if (checklist.length > 0) {
    const shown = checklist.slice(0, checklistCap);
    const list = shown
      .map(
        (item) =>
          `${language === 'hi' ? 'checkbox' : 'checkbox'}: ${cap(item, 120)}`,
      )
      .join('; ');
    const rest = checklist.length - shown.length;
    out +=
      language === 'hi'
        ? ` Checklist: ${list}${rest > 0 ? `; और ${rest} और` : ''}।`
        : ` Checklist: ${list}${rest > 0 ? `; and ${rest} more` : ''}.`;
  }
  return out;
}

export function formatIssueTemplateAsk(
  template: IssueTemplate,
  language: IssueTemplateLanguage = 'en',
): string {
  if (template.unreadable) {
    return unreadableNote(template, language) + readOnlyNote(language);
  }
  const body =
    template.kind === 'form'
      ? formatFormFields(template, language)
      : formatMarkdownAsks(
          template.name,
          template.source,
          template.headings,
          template.checklist,
          language,
        );
  const unreadableValues =
    template.unreadableValues.length > 0
      ? language === 'hi'
        ? ` (${template.unreadableValues.join(', ')} नहीं पढ़ सका।)`
        : ` (${template.unreadableValues.join(', ')} could not be read.)`
      : '';
  return body + unreadableValues + readOnlyNote(language);
}

export function formatIssueTemplateNotFound(
  query: string,
  set: IssueTemplateSet,
  language: IssueTemplateLanguage = 'en',
): string {
  const names = set.templates
    .slice(0, TEMPLATE_CAP)
    .map((template) => template.name)
    .join(', ');
  if (language === 'hi') {
    return (
      `"${query}" नाम का कोई issue template नहीं मिला।` +
      (names ? ` उपलब्ध template हैं: ${names}।` : '') +
      readOnlyNote(language)
    );
  }
  return (
    `No issue template matching "${query}" was found.` +
    (names ? ` The templates available are: ${names}.` : '') +
    readOnlyNote(language)
  );
}

export function formatIssueTemplateAmbiguous(
  query: string,
  matches: IssueTemplate[],
  language: IssueTemplateLanguage = 'en',
): string {
  const names = matches
    .slice(0, TEMPLATE_CAP)
    .map((template) => `${template.name} (${template.source})`)
    .join(', ');
  if (language === 'hi') {
    return `"${query}" से ${matches.length} template match करते हैं: ${names}। कौन सा वाला बताऊँ? पूरा नाम बोलिए।`;
  }
  return `${matches.length} templates match "${query}": ${names}. Which one? Say the full name.`;
}

export function formatPullRequestTemplateAsk(
  set: PullRequestTemplateSet,
  language: IssueTemplateLanguage = 'en',
): string {
  const readable = set.templates.filter((t) => !t.unreadable);
  const tooLarge = set.templates.filter((t) => t.unreadable === 'too-large');
  let out = '';
  if (readable.length === 1) {
    const template = readable[0];
    out = formatMarkdownAsks(
      template.name,
      template.source,
      template.headings,
      template.checklist,
      language,
    );
  } else if (readable.length > 1) {
    const shown = readable.slice(0, 6);
    const parts = shown.map((template) =>
      formatMarkdownAsks(
        template.name,
        template.source,
        template.headings,
        template.checklist,
        language,
        6,
        6,
      ),
    );
    const rest = readable.length - shown.length + set.truncated;
    out =
      (language === 'hi'
        ? `इस repo में ${readable.length} pull request template हैं। `
        : `This repo has ${readable.length} pull request templates. `) +
      parts.join(' ') +
      (rest > 0
        ? language === 'hi'
          ? ` और ${rest} template और हैं, जो मैंने नहीं पढ़े।`
          : ` And ${rest} more templates I did not read.`
        : '');
  } else if (tooLarge.length === 0) {
    return formatNoPullRequestTemplate(language);
  }
  for (const template of tooLarge) {
    out +=
      (out ? ' ' : '') +
      (language === 'hi'
        ? `${template.source} 1 megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
        : `${template.source} is larger than 1 megabyte, so I did not read it.`);
  }
  return out + readOnlyNote(language);
}

export function formatNoIssueTemplates(
  language: IssueTemplateLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई issue template नहीं मिला — मैंने .github/ISSUE_TEMPLATE folder, .github/ISSUE_TEMPLATE.md, root की ISSUE_TEMPLATE.md और docs/ISSUE_TEMPLATE.md देखीं, खुली file से ऊपर तक।'
    : 'No issue templates found — I checked the .github/ISSUE_TEMPLATE folder, .github/ISSUE_TEMPLATE.md, ISSUE_TEMPLATE.md at the root, and docs/ISSUE_TEMPLATE.md, walking up from the open file.';
}

export function formatNoPullRequestTemplate(
  language: IssueTemplateLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई pull request template नहीं मिला — मैंने .github/PULL_REQUEST_TEMPLATE.md, .github/pull_request_template.md, root और docs की PULL_REQUEST_TEMPLATE.md और .github/PULL_REQUEST_TEMPLATE folder देखा, खुली file से ऊपर तक।'
    : 'No pull request template found — I checked .github/PULL_REQUEST_TEMPLATE.md, .github/pull_request_template.md, PULL_REQUEST_TEMPLATE.md at the root and in docs, and the .github/PULL_REQUEST_TEMPLATE folder, walking up from the open file.';
}

export function formatIssueTemplateNoWorkspace(
  language: IssueTemplateLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई workspace खुला नहीं है, इसलिए issue या pull request template नहीं ढूँढ सकता।'
    : 'No workspace is open, so I cannot look for issue or pull request templates.';
}
