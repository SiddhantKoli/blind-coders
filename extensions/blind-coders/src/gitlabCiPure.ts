/**
 * GitLab CI reader — pure TypeScript, no VS Code dependency.
 *
 * The complement to the GitHub Actions reader (actionsPure.ts):
 * a .gitlab-ci.yml is nested YAML whose meaning lives in its
 * indentation — which stages run in which order, which jobs sit
 * in each stage, which of them are manual, and what a job
 * actually does. This module turns that file into spoken
 * answers: explain the pipeline, list its jobs, or explain one
 * job.
 *
 * Parsing reuses jsonNavPure's YAML scanner (parseDataDocument),
 * the same focused-YAML approach as the Actions reader, so flow
 * lists, block scalars and malformed-YAML line numbers behave
 * exactly as JSON/YAML key navigation does. No new dependency.
 * YAML anchors and merge keys are not resolved (same limit as
 * the Actions reader); `extends:` inheritance IS resolved, but
 * only inside this file and the local includes that were read —
 * anything else is said to be unresolved, never guessed.
 *
 * Read-only and offline: a pipeline is never triggered, nothing
 * is fetched (remote/template/project/component includes are
 * named, not downloaded), and variable values are never spoken
 * — names only. A job's script is summarized as a command count
 * plus the first program of each line; full script lines are
 * never read aloud, so a token inline in a command cannot leak.
 * Asked in Hindi, answers are spoken in Hindi (Devanagari),
 * job and stage names staying as written in the file.
 */

import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';

export type GitlabCiLanguage = 'en' | 'hi';

/** A local include the handler tried to read, one level deep. */
export interface GitlabIncludedDoc {
  /** The include path as written in the main file. */
  name: string;
  text?: string;
  problem?: 'missing' | 'tooLarge' | 'outside';
}

export interface GitlabIncludeEntry {
  kind: 'local' | 'remote' | 'template' | 'project' | 'component' | 'unknown';
  /** Spoken name: path, template, project or stripped URL. */
  name: string;
  /** Local path as written, for the handler to read. */
  localPath?: string;
}

export interface GitlabJobSummary {
  name: string;
  hidden: boolean;
  stage: string;
  stageDeclared: boolean;
  /** Include path the job came from, when not the main file. */
  source?: string;
}

export interface GitlabCiInfo {
  stages: string[];
  stagesDeclared: boolean;
  jobs: GitlabJobSummary[];
  templates: GitlabJobSummary[];
  includes: GitlabIncludeEntry[];
  defaultImage?: string;
  workflowName?: string;
  /** workflow:rules count, undefined when no workflow rules. */
  workflowRuleCount?: number;
  globalVariableNames: string[];
  problems: string[];
}

export type GitlabCiParse =
  | { ok: true; info: GitlabCiInfo }
  | { ok: false; error: string; line?: number };

export const GITLAB_JOB_CAP = 12;
export const GITLAB_NAME_CAP = 10;
export const GITLAB_PROGRAM_CAP = 8;
export const GITLAB_INCLUDE_CAP = 10;

/** Top-level keys that configure the pipeline, not jobs. */
const RESERVED = new Set([
  'include',
  'stages',
  'types',
  'default',
  'workflow',
  'variables',
  'image',
  'services',
  'cache',
  'before_script',
  'after_script',
  'spec',
]);

/** GitLab's stages when none are declared. */
const DEFAULT_STAGES = ['build', 'test', 'deploy'];

/** True for a .gitlab-ci.yml / .yaml file name. */
export function isGitlabCiName(fileName: string): boolean {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return /^\.gitlab-ci\.ya?ml$/i.test(base);
}

function child(
  node: DataNode | undefined,
  key: string,
): DataNode | undefined {
  return node?.children.find((entry) => entry.key === key);
}

function scalarOf(node: DataNode | undefined): string | undefined {
  if (!node || node.valueKind === 'object' || node.valueKind === 'array') {
    return undefined;
  }
  const value = node.scalar?.trim();
  return value && value !== 'null' && value !== '~' ? value : undefined;
}

function stringList(node: DataNode | undefined): string[] {
  if (!node) {
    return [];
  }
  if (node.valueKind === 'array') {
    return node.children
      .map((entry) => scalarOf(entry))
      .filter((value): value is string => Boolean(value));
  }
  const single = scalarOf(node);
  return single ? [single] : [];
}

/**
 * A value safe to speak: variable references collapse to the
 * word "variable" (their contents are never expanded), URL
 * query strings (which can carry tokens) are dropped, and the
 * length is capped.
 */
function spokenSafe(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned = value
    .replace(/\$\{[^}]*\}/g, 'variable')
    .replace(/\$[A-Za-z_][A-Za-z0-9_]*/g, 'variable')
    .replace(/([?&][^\s]*)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return undefined;
  }
  return cleaned.length > 80 ? `${cleaned.slice(0, 80)}…` : cleaned;
}

function spokenList(values: string[]): string[] {
  return values
    .map((value) => spokenSafe(value))
    .filter((value): value is string => Boolean(value));
}

function joinSpoken(items: string[], language: GitlabCiLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

function cappedList(
  items: string[],
  cap: number,
  language: GitlabCiLanguage,
): string {
  if (items.length <= cap) {
    return joinSpoken(items, language);
  }
  const rest = items.length - cap;
  const tail = language === 'hi' ? `और बाकी ${rest}` : `and ${rest} more`;
  return `${items.slice(0, cap).join(', ')}, ${tail}`;
}

/** Variable NAMES from a variables: mapping. Values never read. */
function variableNamesOf(node: DataNode | undefined): string[] {
  if (node?.valueKind !== 'object') {
    return [];
  }
  return node.children
    .map((entry) => entry.key)
    .filter((key): key is string => Boolean(key));
}

/** An image: value, scalar or {name: …} mapping. */
function imageOf(node: DataNode | undefined): string | undefined {
  if (!node) {
    return undefined;
  }
  if (node.valueKind === 'object') {
    return spokenSafe(scalarOf(child(node, 'name')));
  }
  return spokenSafe(scalarOf(node));
}

function parseIncludes(root: DataNode): GitlabIncludeEntry[] {
  const include = child(root, 'include');
  if (!include) {
    return [];
  }
  const items =
    include.valueKind === 'array' ? include.children : [include];
  const entries: GitlabIncludeEntry[] = [];
  for (const item of items) {
    const scalar = scalarOf(item);
    if (scalar) {
      // A bare string is a local file, unless it is a URL.
      if (/^https?:\/\//i.test(scalar)) {
        entries.push({ kind: 'remote', name: spokenSafe(scalar) ?? scalar });
      } else {
        entries.push({
          kind: 'local',
          name: spokenSafe(scalar) ?? scalar,
          localPath: scalar,
        });
      }
      continue;
    }
    if (item.valueKind !== 'object') {
      continue;
    }
    const local = scalarOf(child(item, 'local'));
    const remote = scalarOf(child(item, 'remote'));
    const template = scalarOf(child(item, 'template'));
    const project = scalarOf(child(item, 'project'));
    const component = scalarOf(child(item, 'component'));
    if (local) {
      entries.push({
        kind: 'local',
        name: spokenSafe(local) ?? local,
        localPath: local,
      });
    } else if (remote) {
      entries.push({ kind: 'remote', name: spokenSafe(remote) ?? remote });
    } else if (template) {
      entries.push({
        kind: 'template',
        name: spokenSafe(template) ?? template,
      });
    } else if (project) {
      const files = spokenList(stringList(child(item, 'file')));
      const name = files.length > 0 ? `${project} (${files.join(', ')})` : project;
      entries.push({ kind: 'project', name: spokenSafe(name) ?? name });
    } else if (component) {
      entries.push({
        kind: 'component',
        name: spokenSafe(component) ?? component,
      });
    } else {
      const keys = item.children
        .map((entry) => entry.key)
        .filter((key): key is string => Boolean(key));
      entries.push({
        kind: 'unknown',
        name: keys.length > 0 ? keys.join(', ') : 'an include',
      });
    }
  }
  return entries;
}

/**
 * Local include paths as written, capped — the handler reads
 * these one level deep. Malformed YAML yields none; the format
 * functions then refuse the file as unreadable.
 */
export function gitlabLocalIncludes(text: string): string[] {
  const parsed = parseDataDocument(text, 'yaml');
  if (!parsed.ok || parsed.root.valueKind !== 'object') {
    return [];
  }
  return parseIncludes(parsed.root)
    .filter((entry) => entry.localPath)
    .map((entry) => entry.localPath as string)
    .slice(0, GITLAB_INCLUDE_CAP);
}

interface RawJob {
  name: string;
  node: DataNode;
  source?: string;
}

interface RawDoc {
  root: DataNode;
  jobs: Map<string, RawJob>;
  problems: string[];
}

function parseRawDoc(text: string, source?: string): RawDoc | { error: string; line?: number } {
  const parsed = parseDataDocument(text, 'yaml');
  if (!parsed.ok) {
    return { error: parsed.error, line: parsed.line };
  }
  const root = parsed.root;
  if (root.valueKind !== 'object') {
    return { error: 'the top level is not a mapping', line: root.line };
  }
  const jobs = new Map<string, RawJob>();
  const problems: string[] = [];
  for (const entry of root.children) {
    if (!entry.key || RESERVED.has(entry.key)) {
      continue;
    }
    if (entry.valueKind !== 'object') {
      problems.push(entry.key);
      continue;
    }
    jobs.set(entry.key, { name: entry.key, node: entry, source });
  }
  return { root, jobs, problems };
}

interface Merged {
  main: RawDoc;
  jobs: Map<string, RawJob>;
  /** Included docs that parsed, by include name. */
  includedOk: Map<string, RawDoc>;
  /** Spoken problem per included doc name, when it did not parse. */
  includedProblems: Map<string, string>;
  problems: string[];
}

function mergeDocs(
  text: string,
  included: GitlabIncludedDoc[],
): Merged | { error: string; line?: number } {
  const main = parseRawDoc(text);
  if ('error' in main) {
    return main;
  }
  const jobs = new Map<string, RawJob>();
  const includedOk = new Map<string, RawDoc>();
  const includedProblems = new Map<string, string>();
  // Included jobs first, so the main file wins a name clash,
  // the way GitLab merges an include into the main config.
  for (const doc of included.slice(0, GITLAB_INCLUDE_CAP)) {
    if (doc.problem || doc.text === undefined) {
      continue;
    }
    const raw = parseRawDoc(doc.text, doc.name);
    if ('error' in raw) {
      includedProblems.set(
        doc.name,
        raw.line !== undefined
          ? `malformed YAML at line ${raw.line + 1}: ${raw.error}`
          : `malformed YAML: ${raw.error}`,
      );
      continue;
    }
    includedOk.set(doc.name, raw);
    for (const [name, job] of raw.jobs) {
      jobs.set(name, job);
    }
  }
  for (const [name, job] of main.jobs) {
    jobs.set(name, job);
  }
  return {
    main,
    jobs,
    includedOk,
    includedProblems,
    problems: main.problems,
  };
}

/** extends: targets of one job, as written. */
function extendsOf(job: RawJob): string[] {
  return stringList(child(job.node, 'extends'));
}

interface Effective {
  /** Key -> node plus the job it came from. */
  keys: Map<string, { node: DataNode; from: string }>;
  /** extends targets that could not be resolved in-file. */
  unresolved: string[];
}

/**
 * A job's effective keys after extends: parents first (their
 * keys inherited), then the job's own keys overriding. Cycles
 * and missing parents are reported, never looped on or guessed.
 */
function effectiveKeys(merged: Merged, name: string): Effective {
  const keys = new Map<string, { node: DataNode; from: string }>();
  const unresolved: string[] = [];
  const visit = (jobName: string, seen: Set<string>): void => {
    const job = merged.jobs.get(jobName);
    if (!job) {
      unresolved.push(jobName);
      return;
    }
    if (seen.has(jobName)) {
      unresolved.push(jobName);
      return;
    }
    seen.add(jobName);
    for (const parent of extendsOf(job)) {
      visit(parent, seen);
    }
    seen.delete(jobName);
    for (const entry of job.node.children) {
      if (entry.key && entry.key !== 'extends') {
        keys.set(entry.key, { node: entry, from: jobName });
      }
    }
  };
  visit(name, new Set());
  return { keys, unresolved };
}

function stageOf(merged: Merged, job: RawJob): string {
  const effective = effectiveKeys(merged, job.name);
  return spokenSafe(scalarOf(effective.keys.get('stage')?.node)) ?? 'test';
}

function summarize(merged: Merged): GitlabCiInfo {
  const root = merged.main.root;
  let stages = spokenList(
    stringList(child(root, 'stages') ?? child(root, 'types')),
  );
  let stagesDeclared = stages.length > 0;
  if (!stagesDeclared) {
    // A local include may declare the stages the main file uses.
    for (const doc of merged.includedOk.values()) {
      const fromInclude = spokenList(
        stringList(child(doc.root, 'stages') ?? child(doc.root, 'types')),
      );
      if (fromInclude.length > 0) {
        stages = fromInclude;
        stagesDeclared = true;
        break;
      }
    }
  }
  if (!stagesDeclared) {
    stages = [...DEFAULT_STAGES];
  }
  const jobs: GitlabJobSummary[] = [];
  const templates: GitlabJobSummary[] = [];
  // Main-file jobs first, in file order; included jobs after.
  const ordered = [...merged.jobs.values()].sort(
    (a, b) => Number(Boolean(a.source)) - Number(Boolean(b.source)),
  );
  for (const job of ordered) {
    const stage = stageOf(merged, job);
    const summary: GitlabJobSummary = {
      name: job.name,
      hidden: job.name.startsWith('.'),
      stage,
      stageDeclared: stages.includes(stage),
      source: job.source,
    };
    (summary.hidden ? templates : jobs).push(summary);
  }
  const defaultNode = child(root, 'default');
  const defaultImage =
    imageOf(child(defaultNode, 'image')) ?? imageOf(child(root, 'image'));
  const workflow = child(root, 'workflow');
  const workflowRules = child(workflow, 'rules');
  return {
    stages,
    stagesDeclared,
    jobs,
    templates,
    includes: parseIncludes(root),
    defaultImage,
    workflowName: spokenSafe(scalarOf(child(workflow, 'name'))),
    workflowRuleCount:
      workflowRules?.valueKind === 'array'
        ? workflowRules.children.length
        : undefined,
    globalVariableNames: variableNamesOf(child(root, 'variables')),
    problems: merged.problems,
  };
}

/** Parse a GitLab CI document plus its read local includes. */
export function parseGitlabCi(
  text: string,
  included: GitlabIncludedDoc[] = [],
): GitlabCiParse {
  const merged = mergeDocs(text, included);
  if ('error' in merged) {
    return { ok: false, error: merged.error, line: merged.line };
  }
  return { ok: true, info: summarize(merged) };
}

/** only:/except: values, list or {refs: […]} mapping. */
function refList(node: DataNode | undefined): string[] {
  if (!node) {
    return [];
  }
  if (node.valueKind === 'object') {
    return spokenList(stringList(child(node, 'refs')));
  }
  return spokenList(stringList(node));
}

interface ConditionSummary {
  /** Spoken clauses, e.g. "manual", "only on main". */
  clauses: string[];
  manual: boolean;
}

/**
 * when / only / except / rules of one job, summarized. Rule
 * `if:` expressions are counted, never read out — they can
 * name variables, and the count plus the `when:` outcomes are
 * what decides whether the job runs.
 */
function conditionsOf(
  effective: Effective,
  language: GitlabCiLanguage,
): ConditionSummary {
  const hi = language === 'hi';
  const clauses: string[] = [];
  let manual = false;
  const when = spokenSafe(scalarOf(effective.keys.get('when')?.node));
  if (when) {
    manual = when === 'manual';
    const startIn = spokenSafe(
      scalarOf(effective.keys.get('start_in')?.node),
    );
    clauses.push(
      hi
        ? `when: ${when}${startIn ? ` (${startIn} बाद)` : ''}`
        : `when: ${when}${startIn ? ` (after ${startIn})` : ''}`,
    );
  }
  const only = refList(effective.keys.get('only')?.node);
  if (only.length > 0) {
    clauses.push(
      hi
        ? `सिर्फ़ ${cappedList(only, 6, language)} पर (only)`
        : `only on ${cappedList(only, 6, language)}`,
    );
  }
  const except = refList(effective.keys.get('except')?.node);
  if (except.length > 0) {
    clauses.push(
      hi
        ? `${cappedList(except, 6, language)} को छोड़कर (except)`
        : `except ${cappedList(except, 6, language)}`,
    );
  }
  const rules = effective.keys.get('rules')?.node;
  if (rules?.valueKind === 'array' && rules.children.length > 0) {
    const whens = new Set<string>();
    let conditions = 0;
    let changes = false;
    for (const rule of rules.children) {
      const ruleWhen = scalarOf(child(rule, 'when'));
      if (ruleWhen) {
        whens.add(ruleWhen);
        if (ruleWhen === 'manual') {
          manual = true;
        }
      }
      if (child(rule, 'if')) {
        conditions += 1;
      }
      if (child(rule, 'changes') || child(rule, 'exists')) {
        changes = true;
      }
    }
    const parts: string[] = [
      hi
        ? `${rules.children.length} rules`
        : `${rules.children.length} ${rules.children.length === 1 ? 'rule' : 'rules'}`,
    ];
    if (conditions > 0) {
      parts.push(
        hi ? `${conditions} शर्तों के साथ` : `${conditions} with conditions`,
      );
    }
    if (changes) {
      parts.push(hi ? 'file बदलावों पर' : 'on file changes');
    }
    if (whens.size > 0) {
      parts.push(`when: ${[...whens].join(', ')}`);
    }
    clauses.push(parts.join(', '));
  }
  return { clauses, manual };
}

/**
 * The first program of one script line. Leading VAR=value
 * assignments and sudo are stripped (the value is discarded
 * unread), a variable command is named as such, and only the
 * program token survives — arguments are never spoken.
 */
export function firstProgram(line: string): string | undefined {
  let rest = line.trim();
  if (!rest || rest.startsWith('#')) {
    return undefined;
  }
  for (;;) {
    const assignment = /^[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s+/.exec(
      rest,
    );
    if (assignment) {
      rest = rest.slice(assignment[0].length);
      continue;
    }
    if (/^sudo\s+/.test(rest)) {
      rest = rest.replace(/^sudo\s+/, '');
      continue;
    }
    break;
  }
  const token = rest.split(/\s+/)[0]?.replace(/^["']|["']$/g, '') ?? '';
  if (!token) {
    return undefined;
  }
  if (token.includes('$') || token.includes('`')) {
    return 'a variable command';
  }
  const base = token.split('/').pop() ?? token;
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(base)) {
    return 'a command';
  }
  return base.length > 40 ? `${base.slice(0, 40)}…` : base;
}

interface ScriptSummary {
  count: number;
  programs: string[];
}

function scriptOf(node: DataNode | undefined): ScriptSummary {
  if (!node) {
    return { count: 0, programs: [] };
  }
  const lines: string[] = [];
  if (node.valueKind === 'array') {
    for (const item of node.children) {
      const scalar = scalarOf(item);
      if (scalar) {
        lines.push(...scalar.split('\n'));
      }
    }
  } else {
    const scalar = scalarOf(node);
    if (scalar) {
      lines.push(...scalar.split('\n'));
    }
  }
  const programs = lines
    .map((line) => firstProgram(line))
    .filter((program): program is string => Boolean(program));
  return { count: programs.length, programs };
}

function scriptClause(
  label: string,
  script: ScriptSummary,
  language: GitlabCiLanguage,
): string {
  const hi = language === 'hi';
  if (script.count === 0) {
    return hi ? `${label} में कोई command नहीं दिखा` : `${label} has no commands I can see`;
  }
  const programs = cappedList(script.programs, GITLAB_PROGRAM_CAP, language);
  return hi
    ? `${label} में ${script.count} commands हैं, शुरुआत इनसे: ${programs}`
    : `${label} has ${script.count} ${script.count === 1 ? 'command' : 'commands'}, starting with: ${programs}`;
}

/** needs:/dependencies: names; undefined when the key is absent. */
function needsOf(node: DataNode | undefined): string[] | undefined {
  if (!node) {
    return undefined;
  }
  if (node.valueKind !== 'array') {
    const single = spokenSafe(scalarOf(node));
    return single ? [single] : [];
  }
  const names: string[] = [];
  for (const item of node.children) {
    const scalar = spokenSafe(scalarOf(item));
    if (scalar) {
      names.push(scalar);
      continue;
    }
    const job = spokenSafe(scalarOf(child(item, 'job')));
    if (job) {
      names.push(job);
    }
  }
  return names;
}

function readOnlyTail(language: GitlabCiLanguage): string {
  return language === 'hi'
    ? 'मैंने कोई pipeline नहीं चलाया; यह सिर्फ़ पढ़ना है, offline।'
    : 'I did not trigger a pipeline; this is read-only and offline.';
}

function malformedSpoken(
  fileName: string,
  error: string,
  line: number | undefined,
  language: GitlabCiLanguage,
): string {
  const lineText =
    line !== undefined
      ? language === 'hi'
        ? ` line ${line + 1} पर`
        : ` at line ${line + 1}`
      : '';
  return language === 'hi'
    ? `${fileName} पढ़ा नहीं जा सकता: YAML सही नहीं है${lineText}: ${error}। पहले इसे ठीक कीजिए, फिर मैं GitLab CI समझाऊँगा। मैंने कोई pipeline नहीं चलाया।`
    : `${fileName} is unreadable: the YAML is not valid${lineText}: ${error}. Fix that first and I will explain the GitLab CI. I did not trigger a pipeline.`;
}

function includeClauses(
  merged: Merged,
  info: GitlabCiInfo,
  included: GitlabIncludedDoc[],
  language: GitlabCiLanguage,
): string[] {
  const hi = language === 'hi';
  const clauses: string[] = [];
  for (const entry of info.includes.slice(0, GITLAB_INCLUDE_CAP)) {
    if (entry.kind === 'local') {
      const doc = included.find((item) => item.name === entry.localPath);
      const parsed = entry.localPath
        ? merged.includedOk.get(entry.localPath)
        : undefined;
      const problem = entry.localPath
        ? merged.includedProblems.get(entry.localPath)
        : undefined;
      if (parsed) {
        const count = [...parsed.jobs.keys()].filter(
          (name) => !name.startsWith('.'),
        ).length;
        clauses.push(
          hi
            ? `local include ${entry.name} पढ़ा, उससे ${count} jobs`
            : `local include ${entry.name}, read, ${count} ${count === 1 ? 'job' : 'jobs'} from it`,
        );
      } else if (problem) {
        clauses.push(
          hi
            ? `local include ${entry.name} पढ़ा नहीं जा सका: ${problem}`
            : `local include ${entry.name} could not be read: ${problem}`,
        );
      } else if (doc?.problem === 'tooLarge') {
        clauses.push(
          hi
            ? `local include ${entry.name} एक megabyte से बड़ा है, नहीं पढ़ा`
            : `local include ${entry.name} is over one megabyte, not read`,
        );
      } else if (doc?.problem === 'outside') {
        clauses.push(
          hi
            ? `local include ${entry.name} workspace से बाहर है, नहीं पढ़ा`
            : `local include ${entry.name} is outside the workspace, not read`,
        );
      } else {
        clauses.push(
          hi
            ? `local include ${entry.name} मिला नहीं, नहीं पढ़ा`
            : `local include ${entry.name} was not found, not read`,
        );
      }
    } else {
      clauses.push(
        hi
          ? `${entry.kind} include ${entry.name}, सिर्फ़ नाम बताया, offline होने से fetch नहीं किया`
          : `${entry.kind} include ${entry.name}, named only, not fetched because this is offline`,
      );
    }
  }
  if (info.includes.length > GITLAB_INCLUDE_CAP) {
    const rest = info.includes.length - GITLAB_INCLUDE_CAP;
    clauses.push(hi ? `और बाकी ${rest} includes` : `and ${rest} more includes`);
  }
  return clauses;
}

/** "Explain this gitlab ci" — stages, counts, image, workflow, includes. */
export function formatGitlabCiExplain(
  text: string,
  language: GitlabCiLanguage = 'en',
  fileName = '.gitlab-ci.yml',
  included: GitlabIncludedDoc[] = [],
): string {
  const hi = language === 'hi';
  const merged = mergeDocs(text, included);
  if ('error' in merged) {
    return malformedSpoken(fileName, merged.error, merged.line, language);
  }
  const info = summarize(merged);
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `यह ${fileName} है, एक GitLab CI pipeline।`
      : `This is ${fileName}, a GitLab CI pipeline.`,
  );
  const stageCounts = info.stages.map((stage) => {
    const count = info.jobs.filter((job) => job.stage === stage).length;
    return hi
      ? `${stage} (${count} jobs)`
      : `${stage} (${count} ${count === 1 ? 'job' : 'jobs'})`;
  });
  sentences.push(
    info.stagesDeclared
      ? hi
        ? `इसमें ${info.stages.length} stages हैं, इस क्रम में: ${stageCounts.join(', ')}।`
        : `It has ${info.stages.length} ${info.stages.length === 1 ? 'stage' : 'stages'}, in order: ${stageCounts.join(', ')}.`
      : hi
        ? `कोई stages घोषित नहीं हैं, इसलिए GitLab के default stages लागू होते हैं: ${stageCounts.join(', ')}।`
        : `No stages are declared, so GitLab's default stages apply: ${stageCounts.join(', ')}.`,
  );
  const undeclared = info.jobs.filter((job) => !job.stageDeclared);
  if (undeclared.length > 0) {
    sentences.push(
      hi
        ? `ध्यान दें: ${cappedList(undeclared.map((job) => `${job.name} (stage ${job.stage})`), 6, language)} घोषित stages में नहीं हैं।`
        : `Note: ${cappedList(undeclared.map((job) => `${job.name} (stage ${job.stage})`), 6, language)} ${undeclared.length === 1 ? 'is' : 'are'} not in a declared stage.`,
    );
  }
  sentences.push(
    hi
      ? `कुल ${info.jobs.length} jobs हैं${info.templates.length > 0 ? ` और ${info.templates.length} hidden template jobs हैं, जो dot से शुरू होते हैं और खुद नहीं चलते: ${cappedList(info.templates.map((job) => job.name), GITLAB_NAME_CAP, language)}` : ''}।`
      : `There ${info.jobs.length === 1 ? 'is' : 'are'} ${info.jobs.length} ${info.jobs.length === 1 ? 'job' : 'jobs'} in total${info.templates.length > 0 ? ` and ${info.templates.length} hidden template ${info.templates.length === 1 ? 'job' : 'jobs'}, starting with a dot so ${info.templates.length === 1 ? 'it does' : 'they do'} not run by ${info.templates.length === 1 ? 'itself' : 'themselves'}: ${cappedList(info.templates.map((job) => job.name), GITLAB_NAME_CAP, language)}` : ''}.`,
  );
  sentences.push(
    info.defaultImage
      ? hi
        ? `Default image ${info.defaultImage} है।`
        : `The default image is ${info.defaultImage}.`
      : hi
        ? 'कोई default image नहीं दिखी।'
        : 'No default image is set that I can see.',
  );
  if (info.workflowRuleCount !== undefined) {
    sentences.push(
      hi
        ? `Workflow rules मौजूद हैं (${info.workflowRuleCount} rules)${info.workflowName ? `, workflow का नाम ${info.workflowName} है` : ''}, इसलिए पूरी pipeline बनने से पहले ही रोकी जा सकती है।`
        : `Workflow rules are present (${info.workflowRuleCount} ${info.workflowRuleCount === 1 ? 'rule' : 'rules'})${info.workflowName ? `, and the workflow is named ${info.workflowName}` : ''}, so a whole pipeline can be skipped before it is created.`,
    );
  } else {
    sentences.push(
      hi
        ? 'कोई workflow rules नहीं हैं।'
        : 'There are no workflow rules.',
    );
  }
  if (info.includes.length > 0) {
    sentences.push(
      hi
        ? `Includes: ${includeClauses(merged, info, included, language).join('; ')}।`
        : `Includes: ${includeClauses(merged, info, included, language).join('; ')}.`,
    );
  }
  if (info.globalVariableNames.length > 0) {
    sentences.push(
      hi
        ? `Global variables set हैं, सिर्फ़ नाम: ${cappedList(info.globalVariableNames, GITLAB_NAME_CAP, language)}। मैं variable values कभी नहीं पढ़ता।`
        : `Global variables set, names only: ${cappedList(info.globalVariableNames, GITLAB_NAME_CAP, language)}. I never read variable values.`,
    );
  }
  if (info.problems.length > 0) {
    sentences.push(
      hi
        ? `ध्यान दें: ${cappedList(info.problems, 6, language)} mapping नहीं हैं, इसलिए वे jobs की तरह नहीं पढ़े गए।`
        : `Note: ${cappedList(info.problems, 6, language)} ${info.problems.length === 1 ? 'is' : 'are'} not a mapping, so ${info.problems.length === 1 ? 'it was' : 'they were'} not read as a job.`,
    );
  }
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

/** "List gitlab jobs" — name, stage and run conditions, capped. */
export function formatGitlabJobs(
  text: string,
  language: GitlabCiLanguage = 'en',
  fileName = '.gitlab-ci.yml',
  included: GitlabIncludedDoc[] = [],
): string {
  const hi = language === 'hi';
  const merged = mergeDocs(text, included);
  if ('error' in merged) {
    return malformedSpoken(fileName, merged.error, merged.line, language);
  }
  const info = summarize(merged);
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `इस GitLab CI में ${info.jobs.length} jobs हैं।`
      : `This GitLab CI has ${info.jobs.length} ${info.jobs.length === 1 ? 'job' : 'jobs'}.`,
  );
  const describe = (job: GitlabJobSummary): string => {
    const effective = effectiveKeys(merged, job.name);
    const conditions = conditionsOf(effective, language);
    const parts: string[] = [
      hi
        ? `job ${job.name}, stage ${job.stage}${job.stageDeclared ? '' : ' (घोषित नहीं)'}`
        : `Job ${job.name}, stage ${job.stage}${job.stageDeclared ? '' : ' (not a declared stage)'}`,
    ];
    if (job.source) {
      parts.push(
        hi ? `include ${job.source} से` : `from include ${job.source}`,
      );
    }
    if (conditions.manual && !conditions.clauses.some((c) => c.includes('manual'))) {
      parts.push(hi ? 'manual है' : 'is manual');
    }
    parts.push(...conditions.clauses);
    if (effective.keys.has('trigger')) {
      parts.push(
        hi ? 'child pipeline शुरू करता है' : 'triggers a child pipeline',
      );
    }
    return `${parts.join(', ')}.`;
  };
  sentences.push(...info.jobs.slice(0, GITLAB_JOB_CAP).map(describe));
  if (info.jobs.length > GITLAB_JOB_CAP) {
    sentences.push(
      hi
        ? `और बाकी ${info.jobs.length - GITLAB_JOB_CAP} jobs हैं।`
        : `And ${info.jobs.length - GITLAB_JOB_CAP} more jobs.`,
    );
  }
  if (info.templates.length > 0) {
    const names = info.templates
      .slice(0, GITLAB_JOB_CAP)
      .map((job) => job.name);
    sentences.push(
      hi
        ? `Hidden template jobs, जो खुद नहीं चलते: ${cappedList(names, GITLAB_JOB_CAP, language)}।`
        : `Hidden template jobs, which do not run by themselves: ${cappedList(names, GITLAB_JOB_CAP, language)}.`,
    );
  }
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

/** Find a job by spoken name: exact, then separator-insensitive. */
function findJob(merged: Merged, wanted: string): RawJob[] {
  const exact = merged.jobs.get(wanted);
  if (exact) {
    return [exact];
  }
  const fold = (value: string): string =>
    value.toLowerCase().replace(/[\s_-]+/g, '');
  const folded = fold(wanted);
  const byFold = [...merged.jobs.values()].filter(
    (job) => fold(job.name) === folded,
  );
  if (byFold.length > 0) {
    return byFold;
  }
  const lower = wanted.toLowerCase();
  return [...merged.jobs.values()].filter(
    (job) => job.name.toLowerCase() === lower,
  );
}

/** "What does the build job do" — one job in detail. */
export function formatGitlabJob(
  text: string,
  wanted: string,
  language: GitlabCiLanguage = 'en',
  fileName = '.gitlab-ci.yml',
  included: GitlabIncludedDoc[] = [],
): string {
  const hi = language === 'hi';
  const merged = mergeDocs(text, included);
  if ('error' in merged) {
    return malformedSpoken(fileName, merged.error, merged.line, language);
  }
  const info = summarize(merged);
  const name = wanted.trim();
  if (!name) {
    return hi
      ? `किस job के बारे में बताऊँ? Jobs हैं: ${cappedList(info.jobs.map((job) => job.name), GITLAB_NAME_CAP, language)}।`
      : `Which job should I explain? The jobs are: ${cappedList(info.jobs.map((job) => job.name), GITLAB_NAME_CAP, language)}.`;
  }
  const matches = findJob(merged, name);
  if (matches.length === 0) {
    const available = [
      ...info.jobs.map((job) => job.name),
      ...info.templates.map((job) => job.name),
    ];
    return hi
      ? `${fileName} में ${name} नाम का कोई job नहीं मिला। Jobs हैं: ${cappedList(available, GITLAB_NAME_CAP, language)}। मैंने कोई pipeline नहीं चलाया।`
      : `I could not find a job called ${name} in ${fileName}. The jobs are: ${cappedList(available, GITLAB_NAME_CAP, language)}. I did not trigger a pipeline.`;
  }
  if (matches.length > 1) {
    return hi
      ? `${name} से कई jobs मिलते हैं: ${cappedList(matches.map((job) => job.name), GITLAB_NAME_CAP, language)}। पूरा नाम बताइए।`
      : `${name} matches more than one job: ${cappedList(matches.map((job) => job.name), GITLAB_NAME_CAP, language)}. Say the full name.`;
  }
  const job = matches[0];
  const effective = effectiveKeys(merged, job.name);
  const root = merged.main.root;
  const defaultNode = child(root, 'default');
  const sentences: string[] = [];
  const stage = stageOf(merged, job);
  sentences.push(
    hi
      ? `job ${job.name}, stage ${stage}${info.stages.includes(stage) ? '' : ' (घोषित stages में नहीं)'}${job.name.startsWith('.') ? '। यह hidden template job है, खुद नहीं चलता' : ''}${job.source ? `। यह include ${job.source} से आया है` : ''}।`
      : `Job ${job.name}, stage ${stage}${info.stages.includes(stage) ? '' : ' (not a declared stage)'}${job.name.startsWith('.') ? '. It is a hidden template job, so it does not run by itself' : ''}${job.source ? `. It comes from include ${job.source}` : ''}.`,
  );

  const parents = extendsOf(job);
  if (parents.length > 0) {
    const inherited = [...effective.keys.entries()]
      .filter(([, value]) => value.from !== job.name)
      .map(([key]) => key);
    const resolved = parents.filter(
      (parent) => !effective.unresolved.includes(parent),
    );
    if (resolved.length > 0) {
      sentences.push(
        hi
          ? `यह ${joinSpoken(resolved, language)} को extends करता है${inherited.length > 0 ? `; inherited keys: ${cappedList(inherited, GITLAB_NAME_CAP, language)}` : '; कोई key inherit नहीं हुई' }।`
          : `It extends ${joinSpoken(resolved, language)}${inherited.length > 0 ? `; inherited keys: ${cappedList(inherited, GITLAB_NAME_CAP, language)}` : '; no keys are inherited'}.`,
      );
    }
    if (effective.unresolved.length > 0) {
      sentences.push(
        hi
          ? `यह ${joinSpoken(effective.unresolved, language)} को भी extends करता है, जो इस file या पढ़े गए local includes में नहीं मिला, इसलिए वहाँ से inherited keys unresolved हैं।`
          : `It also extends ${joinSpoken(effective.unresolved, language)}, which is not in this file or the local includes I read, so keys inherited from there are unresolved.`,
      );
    }
  }

  const imageEntry = effective.keys.get('image');
  const image = imageOf(imageEntry?.node);
  if (image) {
    sentences.push(
      hi
        ? `Image ${image} है${imageEntry && imageEntry.from !== job.name ? `, ${imageEntry.from} से inherited` : ''}।`
        : `Its image is ${image}${imageEntry && imageEntry.from !== job.name ? `, inherited from ${imageEntry.from}` : ''}.`,
    );
  } else if (info.defaultImage) {
    sentences.push(
      hi
        ? `इसकी अपनी image नहीं है, इसलिए default image ${info.defaultImage} लागू होगी।`
        : `It has no image of its own, so the default image ${info.defaultImage} applies.`,
    );
  } else {
    sentences.push(
      hi ? 'कोई image नहीं दिखी।' : 'No image is set that I can see.',
    );
  }

  const conditions = conditionsOf(effective, language);
  if (conditions.clauses.length > 0) {
    sentences.push(
      hi
        ? `चलने की शर्तें: ${conditions.clauses.join('; ')}${conditions.manual ? '; यह manual job है' : ''}।`
        : `Run conditions: ${conditions.clauses.join('; ')}${conditions.manual ? '; this is a manual job' : ''}.`,
    );
  }

  const before =
    effective.keys.get('before_script')?.node ??
    child(defaultNode, 'before_script') ??
    child(root, 'before_script');
  const beforeScript = scriptOf(before);
  if (beforeScript.count > 0) {
    sentences.push(
      `${scriptClause(hi ? 'before_script' : 'Before the script', beforeScript, language)}.`,
    );
  }
  const script = scriptOf(effective.keys.get('script')?.node);
  if (script.count > 0) {
    sentences.push(
      `${scriptClause(hi ? 'script' : 'The script', script, language)}. ${hi ? 'पूरी script lines मैं कभी नहीं पढ़ता।' : 'I never read full script lines aloud.'}`,
    );
  } else if (effective.keys.has('trigger')) {
    sentences.push(
      hi
        ? 'इसका अपना script नहीं है; यह child pipeline शुरू करता है (trigger)।'
        : 'It has no script of its own; it triggers a child pipeline.',
    );
  } else {
    sentences.push(
      hi
        ? 'कोई script नहीं दिखा।'
        : 'No script is set that I can see.',
    );
  }
  const after =
    effective.keys.get('after_script')?.node ??
    child(defaultNode, 'after_script') ??
    child(root, 'after_script');
  const afterScript = scriptOf(after);
  if (afterScript.count > 0) {
    sentences.push(
      `${scriptClause(hi ? 'after_script' : 'After the script', afterScript, language)}.`,
    );
  }

  const jobVariables = variableNamesOf(effective.keys.get('variables')?.node);
  const allVariables = [
    ...new Set([...info.globalVariableNames, ...jobVariables]),
  ];
  if (allVariables.length > 0) {
    sentences.push(
      hi
        ? `Variables set हैं, सिर्फ़ नाम: ${cappedList(allVariables, GITLAB_NAME_CAP, language)}। मैं variable values कभी नहीं पढ़ता।`
        : `Variables set, names only: ${cappedList(allVariables, GITLAB_NAME_CAP, language)}. I never read variable values.`,
    );
  }

  const artifacts = effective.keys.get('artifacts')?.node;
  if (artifacts) {
    const paths = spokenList(stringList(child(artifacts, 'paths')));
    const expire = spokenSafe(scalarOf(child(artifacts, 'expire_in')));
    const reports = child(artifacts, 'reports');
    const reportNames =
      reports?.valueKind === 'object'
        ? reports.children
            .map((entry) => entry.key)
            .filter((key): key is string => Boolean(key))
        : [];
    const parts: string[] = [];
    if (paths.length > 0) {
      parts.push(
        hi
          ? `paths: ${cappedList(paths, 6, language)}`
          : `paths: ${cappedList(paths, 6, language)}`,
      );
    }
    if (reportNames.length > 0) {
      parts.push(`reports: ${cappedList(reportNames, 6, language)}`);
    }
    if (expire) {
      parts.push(hi ? `${expire} में expire` : `expires in ${expire}`);
    }
    sentences.push(
      hi
        ? `Artifacts रखे जाते हैं${parts.length > 0 ? `: ${parts.join('; ')}` : ''}।`
        : `It keeps artifacts${parts.length > 0 ? `: ${parts.join('; ')}` : ''}.`,
    );
  }

  const cache = effective.keys.get('cache')?.node ?? child(defaultNode, 'cache') ?? child(root, 'cache');
  if (cache) {
    const caches = cache.valueKind === 'array' ? cache.children : [cache];
    const withKey = caches.some((entry) => child(entry, 'key') !== undefined);
    const cachePaths = caches.flatMap((entry) =>
      spokenList(stringList(child(entry, 'paths'))),
    );
    sentences.push(
      hi
        ? `Cache ${caches.length > 1 ? `${caches.length} caches हैं` : 'मौजूद है'}, ${withKey ? 'key set है' : 'कोई explicit key नहीं दिखी'}${cachePaths.length > 0 ? `, paths: ${cappedList(cachePaths, 6, language)}` : ''}।`
        : `It uses a cache${caches.length > 1 ? ` (${caches.length} caches)` : ''}, ${withKey ? 'with a cache key set' : 'with no explicit cache key I can see'}${cachePaths.length > 0 ? `, paths: ${cappedList(cachePaths, 6, language)}` : ''}.`,
    );
  }

  const needs = needsOf(effective.keys.get('needs')?.node);
  if (needs !== undefined) {
    sentences.push(
      needs.length > 0
        ? hi
          ? `इसे पहले चाहिए (needs): ${cappedList(needs, GITLAB_NAME_CAP, language)}।`
          : `It needs first: ${cappedList(needs, GITLAB_NAME_CAP, language)}.`
        : hi
          ? 'needs खाली है, इसलिए यह stage का इंतज़ार किए बिना शुरू हो सकता है।'
          : 'Its needs list is empty, so it can start without waiting for its stage.',
    );
  }
  const dependencies = needsOf(effective.keys.get('dependencies')?.node);
  if (dependencies !== undefined && dependencies.length > 0) {
    sentences.push(
      hi
        ? `Artifacts इन jobs से लेता है (dependencies): ${cappedList(dependencies, GITLAB_NAME_CAP, language)}।`
        : `It takes artifacts from (dependencies): ${cappedList(dependencies, GITLAB_NAME_CAP, language)}.`,
    );
  }

  const allowFailure = effective.keys.get('allow_failure')?.node;
  if (allowFailure) {
    if (allowFailure.valueKind === 'object') {
      const codes = stringList(child(allowFailure, 'exit_codes'));
      sentences.push(
        hi
          ? `allow_failure set है${codes.length > 0 ? `, exit codes ${cappedList(codes, 6, language)} के लिए` : ''}, इसलिए इसके fail होने से pipeline नहीं रुकेगी।`
          : `allow_failure is set${codes.length > 0 ? ` for exit codes ${cappedList(codes, 6, language)}` : ''}, so its failure will not fail the pipeline.`,
      );
    } else {
      const value = scalarOf(allowFailure);
      sentences.push(
        value === 'true'
          ? hi
            ? 'allow_failure true है, इसलिए इसके fail होने से pipeline नहीं रुकेगी।'
            : 'allow_failure is true, so its failure will not fail the pipeline.'
          : hi
            ? 'allow_failure false है।'
            : 'allow_failure is false.',
      );
    }
  }

  const retry = effective.keys.get('retry')?.node ?? child(defaultNode, 'retry');
  if (retry) {
    if (retry.valueKind === 'object') {
      const max = scalarOf(child(retry, 'max'));
      const retryWhen = spokenList(stringList(child(retry, 'when')));
      sentences.push(
        hi
          ? `Retry set है${max ? `, ज़्यादा से ज़्यादा ${max} बार` : ''}${retryWhen.length > 0 ? `, इन हालातों में: ${cappedList(retryWhen, 6, language)}` : ''}।`
          : `Retry is set${max ? `, up to ${max} times` : ''}${retryWhen.length > 0 ? `, when: ${cappedList(retryWhen, 6, language)}` : ''}.`,
      );
    } else {
      const value = scalarOf(retry);
      if (value) {
        sentences.push(
          hi ? `Retry ${value} बार set है।` : `Retry is set to ${value}.`,
        );
      }
    }
  }

  const tags = spokenList(
    stringList(effective.keys.get('tags')?.node ?? child(defaultNode, 'tags')),
  );
  if (tags.length > 0) {
    sentences.push(
      hi
        ? `Runner tags: ${cappedList(tags, GITLAB_NAME_CAP, language)}।`
        : `Runner tags: ${cappedList(tags, GITLAB_NAME_CAP, language)}.`,
    );
  }

  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

export function formatGitlabCiNoFile(
  openName: string | undefined,
  language: GitlabCiLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `${openName} के पास या workspace root तक कोई .gitlab-ci.yml नहीं मिली, इसलिए GitLab CI नहीं पढ़ सकता। मैंने कोई pipeline नहीं चलाया।`
      : 'कोई .gitlab-ci.yml नहीं मिली, इसलिए GitLab CI नहीं पढ़ सकता। पहले workspace खोलिए। मैंने कोई pipeline नहीं चलाया।';
  }
  return openName
    ? `I could not find a .gitlab-ci.yml beside ${openName} or walking up to the workspace root, so I cannot read the GitLab CI. I did not trigger a pipeline.`
    : 'I could not find a .gitlab-ci.yml, so I cannot read the GitLab CI. Open a workspace first. I did not trigger a pipeline.';
}

export function formatGitlabCiTooLarge(
  fileName: string,
  language: GitlabCiLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ा है, इसलिए मैं उसे आधा नहीं पढ़ूँगा। मैंने कोई pipeline नहीं चलाया।`
    : `${fileName} is over one megabyte, so I will not half-read it. I did not trigger a pipeline.`;
}
