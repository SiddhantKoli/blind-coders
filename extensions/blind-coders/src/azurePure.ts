/**
 * Azure Pipelines reader — pure TypeScript, no VS Code
 * dependency.
 *
 * The complement to the GitHub Actions reader (actionsPure.ts)
 * and the GitLab CI reader (gitlabCiPure.ts): an
 * azure-pipelines.yml is nested YAML whose meaning lives in
 * its indentation — which branches and paths trigger it, which
 * stages and jobs run in which order, what pool they run on,
 * and what a job's steps actually do. This module turns that
 * file into spoken answers: explain the pipeline, list its
 * jobs, or explain one job.
 *
 * Parsing reuses jsonNavPure's YAML scanner
 * (parseDataDocument), the same focused-YAML approach as the
 * Actions and GitLab readers, so flow lists, block scalars
 * and malformed-YAML line numbers behave exactly as JSON/YAML
 * key navigation does. No new dependency. YAML anchors and
 * merge keys are not resolved (same limit as the other
 * readers); local template files are read one level deep by
 * the handler and named with a summary of what they hold,
 * but their jobs and steps are not merged into this file's —
 * a template step or job is named as a template, never
 * guessed at. Templates in another repository (path@repo)
 * are named only, never fetched: this is offline.
 *
 * Read-only and offline: a pipeline is never triggered,
 * nothing is fetched, and variable values are never spoken —
 * names only, variable groups named, and $(VAR) references
 * named without expanding them. Task inputs are never read
 * aloud, and a script/bash/pwsh step is summarized as a
 * command count plus the first program of each line; full
 * script lines are never read aloud, so a token inline in a
 * command cannot leak. Conditions are noted as present (the
 * simple succeeded()/failed()/always() forms named), never
 * read verbatim. Asked in Hindi, answers are spoken in Hindi
 * (Devanagari), stage and job names staying as written.
 */

import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';
import { firstProgram } from './gitlabCiPure';

export type AzureLanguage = 'en' | 'hi';

/** A local template file the handler tried to read, one level. */
export interface AzureTemplateDoc {
  /** The template path as written in the main file. */
  name: string;
  text?: string;
  problem?: 'missing' | 'tooLarge' | 'outside';
}

export interface AzureJobSummary {
  name: string;
  displayName?: string;
  kind: 'job' | 'deployment' | 'template';
  stage?: string;
  environment?: string;
}

export interface AzureStageSummary {
  name: string;
  displayName?: string;
  kind: 'stage' | 'template';
  jobCount: number;
}

export interface AzureInfo {
  stages: AzureStageSummary[];
  jobs: AzureJobSummary[];
  /** Root steps with no jobs/stages: one implicit job. */
  implicitStepCount: number;
  variableNames: string[];
  variableGroups: string[];
  templateRefs: string[];
  variableReferences: string[];
}

export type AzureParse =
  | { ok: true; info: AzureInfo }
  | { ok: false; error: string; line?: number };

export const AZURE_JOB_CAP = 12;
export const AZURE_NAME_CAP = 10;
export const AZURE_STEP_CAP = 12;
export const AZURE_TEMPLATE_CAP = 10;

/** True for an azure-pipelines.yml / .yaml file name. */
export function isAzurePipelinesName(fileName: string): boolean {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return /^azure-pipelines\.ya?ml$/i.test(base);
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
 * A value safe to speak: $(VAR) references are named as
 * variables (never expanded), $[ … ] and ${{ … }} expressions
 * collapse to the word "expression" (they can carry literal
 * secrets), URL query strings are dropped, length capped.
 */
function spokenSafe(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned = value
    .replace(/\$\(([A-Za-z_][A-Za-z0-9_.-]*)\)/g, 'variable $1')
    .replace(/\$\[[^\]]*\]/g, 'an expression')
    .replace(/\$\{\{[^}]*\}\}/g, 'an expression')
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

function joinSpoken(items: string[], language: AzureLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

function cappedList(
  items: string[],
  cap: number,
  language: AzureLanguage,
): string {
  if (items.length <= cap) {
    return joinSpoken(items, language);
  }
  const rest = items.length - cap;
  const tail = language === 'hi' ? `और बाकी ${rest}` : `and ${rest} more`;
  return `${items.slice(0, cap).join(', ')}, ${tail}`;
}

/**
 * A task reference spoken readably: UseDotNet@2 becomes
 * "Use Dot Net version 2", DotNetCoreCLI@2 becomes
 * "Dot Net Core CLI version 2". A task with no version, or a
 * name that is already words, stays as written.
 */
export function spokenTaskName(task: string): string {
  const at = task.lastIndexOf('@');
  const name = at > 0 ? task.slice(0, at) : task;
  const version = at > 0 ? task.slice(at + 1) : undefined;
  const words = name
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  const spoken = spokenSafe(words) ?? words;
  return version && /^[0-9][0-9A-Za-z.-]*$/.test(version)
    ? `${spoken} version ${version}`
    : spoken;
}

interface VariablesInfo {
  names: string[];
  groups: string[];
  templates: string[];
}

/**
 * Variable NAMES from a variables: node, in either form —
 * mapping (name: value) or list (- name: … / - group: … /
 * - template: …). Values are never read.
 */
function variablesOf(node: DataNode | undefined): VariablesInfo {
  const info: VariablesInfo = { names: [], groups: [], templates: [] };
  if (!node) {
    return info;
  }
  if (node.valueKind === 'object') {
    info.names = node.children
      .map((entry) => entry.key)
      .filter((key): key is string => Boolean(key));
    return info;
  }
  if (node.valueKind === 'array') {
    for (const item of node.children) {
      if (item.valueKind !== 'object') {
        continue;
      }
      const name = scalarOf(child(item, 'name'));
      const group = scalarOf(child(item, 'group'));
      const template = scalarOf(child(item, 'template'));
      if (name) {
        info.names.push(name);
      } else if (group) {
        info.groups.push(spokenSafe(group) ?? group);
      } else if (template) {
        info.templates.push(template);
      }
    }
  }
  return info;
}

/** Every template: reference in the file, in file order. */
function templateRefsOf(root: DataNode): string[] {
  const refs: string[] = [];
  const walk = (node: DataNode): void => {
    for (const entry of node.children) {
      if (entry.key === 'template') {
        const value = scalarOf(entry);
        if (value && !refs.includes(value)) {
          refs.push(value);
        }
      }
      walk(entry);
    }
  };
  walk(root);
  return refs;
}

/** A template in this repo, as opposed to path@other-repo. */
function isLocalTemplate(ref: string): boolean {
  return (
    !ref.includes('@') &&
    !/^https?:\/\//i.test(ref) &&
    !ref.includes('$(')
  );
}

/**
 * Local template paths as written, capped — the handler reads
 * these one level deep. Malformed YAML yields none; the
 * format functions then refuse the file as unreadable.
 */
export function azureLocalTemplates(text: string): string[] {
  const parsed = parseDataDocument(text, 'yaml');
  if (!parsed.ok || parsed.root.valueKind !== 'object') {
    return [];
  }
  return templateRefsOf(parsed.root)
    .filter(isLocalTemplate)
    .slice(0, AZURE_TEMPLATE_CAP);
}

/**
 * $(VAR) and variables.name references under a node, named
 * only. The variables: subtree is skipped, so a value that
 * happens to be a reference is never read either.
 */
function variableReferencesOf(root: DataNode): string[] {
  const refs: string[] = [];
  const add = (name: string): void => {
    if (!refs.includes(name)) {
      refs.push(name);
    }
  };
  const walk = (node: DataNode): void => {
    for (const entry of node.children) {
      if (entry.key === 'variables') {
        continue;
      }
      const scalar = scalarOf(entry);
      if (scalar) {
        for (const match of scalar.matchAll(
          /\$\(([A-Za-z_][A-Za-z0-9_.-]*)\)/g,
        )) {
          add(match[1]);
        }
        for (const match of scalar.matchAll(
          /variables(?:\.([A-Za-z_][A-Za-z0-9_]*)|\['([^']+)'\])/g,
        )) {
          add(match[1] ?? match[2]);
        }
      }
      walk(entry);
    }
  };
  walk(root);
  return refs;
}

interface RawJob {
  summary: AzureJobSummary;
  node: DataNode;
}

interface RawStage {
  summary: AzureStageSummary;
  node: DataNode;
  jobs: RawJob[];
}

interface RawDoc {
  root: DataNode;
  stages: RawStage[];
  /** Jobs with no stages (or root-level jobs beside stages). */
  jobs: RawJob[];
  implicitSteps: DataNode[];
}

function environmentOf(node: DataNode): string | undefined {
  const environment = child(node, 'environment');
  if (!environment) {
    return undefined;
  }
  if (environment.valueKind === 'object') {
    return spokenSafe(scalarOf(child(environment, 'name')));
  }
  return spokenSafe(scalarOf(environment));
}

function parseJob(item: DataNode, stage?: string): RawJob | undefined {
  if (item.valueKind !== 'object') {
    return undefined;
  }
  const template = scalarOf(child(item, 'template'));
  const jobName = scalarOf(child(item, 'job'));
  const deploymentName = scalarOf(child(item, 'deployment'));
  if (!template && !jobName && !deploymentName) {
    return undefined;
  }
  const kind = template
    ? 'template'
    : deploymentName
      ? 'deployment'
      : 'job';
  return {
    node: item,
    summary: {
      name: spokenSafe(template ?? deploymentName ?? jobName) ?? '',
      displayName: spokenSafe(scalarOf(child(item, 'displayName'))),
      kind,
      stage,
      environment: deploymentName ? environmentOf(item) : undefined,
    },
  };
}

function jobsOf(node: DataNode | undefined, stage?: string): RawJob[] {
  if (node?.valueKind !== 'array') {
    return [];
  }
  return node.children
    .map((item) => parseJob(item, stage))
    .filter((job): job is RawJob => Boolean(job));
}

function parseRawDoc(
  text: string,
): RawDoc | { error: string; line?: number } {
  const parsed = parseDataDocument(text, 'yaml');
  if (!parsed.ok) {
    return { error: parsed.error, line: parsed.line };
  }
  const root = parsed.root;
  if (root.valueKind !== 'object') {
    return { error: 'the top level is not a mapping', line: root.line };
  }
  const stages: RawStage[] = [];
  const stagesNode = child(root, 'stages');
  if (stagesNode?.valueKind === 'array') {
    for (const item of stagesNode.children) {
      if (item.valueKind !== 'object') {
        continue;
      }
      const template = scalarOf(child(item, 'template'));
      const stageName = scalarOf(child(item, 'stage'));
      if (!template && !stageName) {
        continue;
      }
      const name = spokenSafe(template ?? stageName) ?? '';
      const jobs = template ? [] : jobsOf(child(item, 'jobs'), name);
      stages.push({
        node: item,
        jobs,
        summary: {
          name,
          displayName: spokenSafe(scalarOf(child(item, 'displayName'))),
          kind: template ? 'template' : 'stage',
          jobCount: jobs.length,
        },
      });
    }
  }
  const stepsNode = child(root, 'steps');
  return {
    root,
    stages,
    jobs: jobsOf(child(root, 'jobs')),
    implicitSteps:
      stepsNode?.valueKind === 'array' ? stepsNode.children : [],
  };
}

function allJobs(doc: RawDoc): RawJob[] {
  return [...doc.stages.flatMap((stage) => stage.jobs), ...doc.jobs];
}

function summarize(doc: RawDoc): AzureInfo {
  const variables = variablesOf(child(doc.root, 'variables'));
  return {
    stages: doc.stages.map((stage) => stage.summary),
    jobs: allJobs(doc).map((job) => job.summary),
    implicitStepCount: doc.implicitSteps.length,
    variableNames: variables.names,
    variableGroups: variables.groups,
    templateRefs: templateRefsOf(doc.root),
    variableReferences: variableReferencesOf(doc.root),
  };
}

/** Parse an Azure Pipelines document. */
export function parseAzurePipeline(text: string): AzureParse {
  const doc = parseRawDoc(text);
  if ('error' in doc) {
    return { ok: false, error: doc.error, line: doc.line };
  }
  return { ok: true, info: summarize(doc) };
}

/** include/exclude lists under trigger branches/paths/tags. */
function includeExclude(
  node: DataNode | undefined,
): { include: string[]; exclude: string[] } {
  if (!node) {
    return { include: [], exclude: [] };
  }
  if (node.valueKind === 'object') {
    return {
      include: spokenList(stringList(child(node, 'include'))),
      exclude: spokenList(stringList(child(node, 'exclude'))),
    };
  }
  return { include: spokenList(stringList(node)), exclude: [] };
}

function filterClause(
  labelEn: string,
  labelHi: string,
  filter: { include: string[]; exclude: string[] },
  language: AzureLanguage,
): string | undefined {
  const hi = language === 'hi';
  if (filter.include.length === 0 && filter.exclude.length === 0) {
    return undefined;
  }
  const parts: string[] = [];
  if (filter.include.length > 0) {
    parts.push(cappedList(filter.include, 6, language));
  }
  if (filter.exclude.length > 0) {
    parts.push(
      hi
        ? `${cappedList(filter.exclude, 6, language)} को छोड़कर`
        : `excluding ${cappedList(filter.exclude, 6, language)}`,
    );
  }
  return `${hi ? labelHi : labelEn} ${parts.join(', ')}`;
}

/**
 * A trigger: or pr: node summarized — branches, paths and
 * tags with their include/exclude lists, batch/autoCancel
 * noted, `none` said plainly, absent said as not written
 * (Azure's defaults are not guessed at).
 */
function triggerClause(
  root: DataNode,
  key: 'trigger' | 'pr',
  language: AzureLanguage,
): string {
  const hi = language === 'hi';
  const label =
    key === 'trigger'
      ? hi
        ? 'CI trigger'
        : 'The CI trigger'
      : hi
        ? 'Pull request trigger'
        : 'The pull request trigger';
  const node = child(root, key);
  if (!node) {
    return hi
      ? `${label} file में लिखा नहीं है।`
      : `${label} is not written in the file.`;
  }
  const scalar = scalarOf(node);
  if (scalar === 'none' || scalar === 'false') {
    return hi
      ? `${label} बंद है (none)।`
      : `${label} is off (none).`;
  }
  if (node.valueKind === 'array') {
    const branches = spokenList(stringList(node));
    return hi
      ? `${label} इन branches पर चलता है: ${cappedList(branches, 6, language)}।`
      : `${label} runs on branches: ${cappedList(branches, 6, language)}.`;
  }
  if (node.valueKind !== 'object') {
    return hi
      ? `${label} मौजूद है।`
      : `${label} is present.`;
  }
  const parts = [
    filterClause(
      'on branches',
      'branches पर',
      includeExclude(child(node, 'branches')),
      language,
    ),
    filterClause(
      'for paths',
      'paths के लिए',
      includeExclude(child(node, 'paths')),
      language,
    ),
    filterClause(
      'on tags',
      'tags पर',
      includeExclude(child(node, 'tags')),
      language,
    ),
  ].filter((part): part is string => Boolean(part));
  if (scalarOf(child(node, 'batch')) === 'true') {
    parts.push(hi ? 'batching के साथ' : 'with batching');
  }
  if (scalarOf(child(node, 'autoCancel')) === 'true') {
    parts.push(hi ? 'auto-cancel के साथ' : 'with auto-cancel');
  }
  if (parts.length === 0) {
    return hi ? `${label} मौजूद है।` : `${label} is present.`;
  }
  return hi
    ? `${label} ${parts.join(', ')} चलता है।`
    : `${label} runs ${parts.join(', ')}.`;
}

function schedulesClause(
  root: DataNode,
  language: AzureLanguage,
): string | undefined {
  const hi = language === 'hi';
  const node = child(root, 'schedules');
  if (node?.valueKind !== 'array' || node.children.length === 0) {
    return undefined;
  }
  const named = node.children.map((item) => {
    const displayName = spokenSafe(scalarOf(child(item, 'displayName')));
    const cron = scalarOf(child(item, 'cron'));
    const branches = includeExclude(child(item, 'branches')).include;
    const base =
      displayName ??
      (cron ? (hi ? `cron ${cron}` : `cron ${cron}`) : hi ? 'एक schedule' : 'a schedule');
    const withCron =
      displayName && cron ? `${base} (cron ${cron})` : base;
    return branches.length > 0
      ? hi
        ? `${withCron}, branches ${cappedList(branches, 4, language)} पर`
        : `${withCron}, on branches ${cappedList(branches, 4, language)}`
      : withCron;
  });
  return hi
    ? `Schedules: ${cappedList(named, 4, language)}।`
    : `Schedules: ${cappedList(named, 4, language)}.`;
}

/** A pool: node — vmImage, named pool, demands counted. */
function poolClause(
  node: DataNode | undefined,
  language: AzureLanguage,
): string | undefined {
  const hi = language === 'hi';
  if (!node) {
    return undefined;
  }
  const scalar = scalarOf(node);
  if (scalar) {
    return `pool ${spokenSafe(scalar) ?? scalar}`;
  }
  if (node.valueKind !== 'object') {
    return undefined;
  }
  const parts: string[] = [];
  const vmImage = spokenSafe(scalarOf(child(node, 'vmImage')));
  const name = spokenSafe(scalarOf(child(node, 'name')));
  if (vmImage) {
    parts.push(hi ? `vmImage ${vmImage}` : `vmImage ${vmImage}`);
  }
  if (name) {
    parts.push(hi ? `pool ${name}` : `pool ${name}`);
  }
  const demands = child(node, 'demands');
  if (demands) {
    const count =
      demands.valueKind === 'array'
        ? demands.children.length
        : demands.valueKind === 'object'
          ? demands.children.length
          : 1;
    parts.push(
      hi ? `${count} demands के साथ` : `with ${count} ${count === 1 ? 'demand' : 'demands'}`,
    );
  }
  const container = child(node, 'container');
  if (container) {
    const image =
      container.valueKind === 'object'
        ? spokenSafe(scalarOf(child(container, 'image')))
        : spokenSafe(scalarOf(container));
    if (image) {
      parts.push(hi ? `container ${image} में` : `in container ${image}`);
    }
  }
  return parts.length > 0 ? parts.join(', ') : undefined;
}

/** dependsOn: names; undefined absent, empty list stays empty. */
function dependsOnOf(node: DataNode): string[] | undefined {
  const depends = child(node, 'dependsOn');
  if (!depends) {
    return undefined;
  }
  return spokenList(stringList(depends));
}

const SIMPLE_CONDITIONS = new Set([
  'succeeded()',
  'failed()',
  'always()',
  'canceled()',
  'succeededOrFailed()',
]);

/**
 * A condition: noted as present, the simple status forms
 * named, anything longer never read verbatim — it can
 * compare against a literal secret.
 */
function conditionClause(
  node: DataNode,
  language: AzureLanguage,
): string | undefined {
  const hi = language === 'hi';
  const condition = scalarOf(child(node, 'condition'));
  if (!condition) {
    return undefined;
  }
  if (SIMPLE_CONDITIONS.has(condition.replace(/\s+/g, ''))) {
    return hi
      ? `condition ${condition} है`
      : `its condition is ${condition}`;
  }
  return hi
    ? 'एक condition set है, जो मैं शब्दशः नहीं पढ़ता'
    : 'a condition is set, which I do not read verbatim';
}

/** strategy.matrix configuration names; values never read. */
function matrixClause(
  node: DataNode,
  language: AzureLanguage,
): string | undefined {
  const hi = language === 'hi';
  const strategy = child(node, 'strategy');
  const matrix = child(strategy, 'matrix');
  const parallel = scalarOf(child(strategy, 'parallel'));
  const parts: string[] = [];
  if (matrix?.valueKind === 'object' && matrix.children.length > 0) {
    const configs = matrix.children
      .map((entry) => entry.key)
      .filter((key): key is string => Boolean(key));
    parts.push(
      hi
        ? `matrix है, configurations: ${cappedList(configs, 6, language)}`
        : `it has a matrix, configurations: ${cappedList(configs, 6, language)}`,
    );
  } else if (matrix) {
    parts.push(hi ? 'matrix है' : 'it has a matrix');
  }
  if (parallel) {
    parts.push(
      hi ? `parallel ${parallel} है` : `parallel is ${parallel}`,
    );
  }
  return parts.length > 0 ? parts.join(', ') : undefined;
}

function readOnlyTail(language: AzureLanguage): string {
  return language === 'hi'
    ? 'मैंने कोई pipeline नहीं चलाया; यह सिर्फ़ पढ़ना है, offline।'
    : 'I did not trigger a pipeline; this is read-only and offline.';
}

function malformedSpoken(
  fileName: string,
  error: string,
  line: number | undefined,
  language: AzureLanguage,
): string {
  const lineText =
    line !== undefined
      ? language === 'hi'
        ? ` line ${line + 1} पर`
        : ` at line ${line + 1}`
      : '';
  return language === 'hi'
    ? `${fileName} पढ़ा नहीं जा सकता: YAML सही नहीं है${lineText}: ${error}। पहले इसे ठीक कीजिए, फिर मैं Azure pipeline समझाऊँगा। मैंने कोई pipeline नहीं चलाया।`
    : `${fileName} is unreadable: the YAML is not valid${lineText}: ${error}. Fix that first and I will explain the Azure pipeline. I did not trigger a pipeline.`;
}

/** What a read template file holds, counted, never merged. */
function templateContents(text: string, language: AzureLanguage): string {
  const hi = language === 'hi';
  const doc = parseRawDoc(text);
  if ('error' in doc) {
    return hi
      ? `पढ़ा नहीं जा सका: YAML सही नहीं है${doc.line !== undefined ? ` line ${doc.line + 1} पर` : ''}`
      : `could not be read: malformed YAML${doc.line !== undefined ? ` at line ${doc.line + 1}` : ''}`;
  }
  const parts: string[] = [];
  if (doc.stages.length > 0) {
    parts.push(
      hi ? `${doc.stages.length} stages` : `${doc.stages.length} ${doc.stages.length === 1 ? 'stage' : 'stages'}`,
    );
  }
  const jobs = allJobs(doc).length;
  if (jobs > 0) {
    parts.push(hi ? `${jobs} jobs` : `${jobs} ${jobs === 1 ? 'job' : 'jobs'}`);
  }
  if (doc.implicitSteps.length > 0) {
    parts.push(
      hi
        ? `${doc.implicitSteps.length} steps`
        : `${doc.implicitSteps.length} ${doc.implicitSteps.length === 1 ? 'step' : 'steps'}`,
    );
  }
  const variables = variablesOf(child(doc.root, 'variables'));
  const variableCount =
    variables.names.length + variables.groups.length;
  if (variableCount > 0) {
    parts.push(
      hi
        ? `${variableCount} variables या groups`
        : `${variableCount} ${variableCount === 1 ? 'variable or group' : 'variables or groups'}`,
    );
  }
  if (parts.length === 0) {
    const keys = doc.root.children
      .map((entry) => entry.key)
      .filter((key): key is string => Boolean(key));
    return hi
      ? `पढ़ा, उसमें है: ${cappedList(keys, 6, language)}`
      : `read, holding: ${cappedList(keys, 6, language)}`;
  }
  return hi
    ? `पढ़ा, उसमें ${parts.join(', ')} हैं`
    : `read, holding ${parts.join(', ')}`;
}

function templateClauses(
  info: AzureInfo,
  templates: AzureTemplateDoc[],
  language: AzureLanguage,
): string[] {
  const hi = language === 'hi';
  const clauses: string[] = [];
  for (const ref of info.templateRefs.slice(0, AZURE_TEMPLATE_CAP)) {
    const name = spokenSafe(ref) ?? ref;
    if (!isLocalTemplate(ref)) {
      clauses.push(
        hi
          ? `template ${name}, सिर्फ़ नाम बताया, offline होने से fetch नहीं किया`
          : `template ${name}, named only, not fetched because this is offline`,
      );
      continue;
    }
    const doc = templates.find((item) => item.name === ref);
    if (doc?.text !== undefined) {
      clauses.push(
        hi
          ? `local template ${name}, ${templateContents(doc.text, language)}`
          : `local template ${name}, ${templateContents(doc.text, language)}`,
      );
    } else if (doc?.problem === 'tooLarge') {
      clauses.push(
        hi
          ? `local template ${name} एक megabyte से बड़ा है, नहीं पढ़ा`
          : `local template ${name} is over one megabyte, not read`,
      );
    } else if (doc?.problem === 'outside') {
      clauses.push(
        hi
          ? `local template ${name} workspace से बाहर है, नहीं पढ़ा`
          : `local template ${name} is outside the workspace, not read`,
      );
    } else {
      clauses.push(
        hi
          ? `local template ${name} मिला नहीं, नहीं पढ़ा`
          : `local template ${name} was not found, not read`,
      );
    }
  }
  if (info.templateRefs.length > AZURE_TEMPLATE_CAP) {
    const rest = info.templateRefs.length - AZURE_TEMPLATE_CAP;
    clauses.push(hi ? `और बाकी ${rest} templates` : `and ${rest} more templates`);
  }
  return clauses;
}

function variablesSentence(
  variables: VariablesInfo,
  language: AzureLanguage,
): string | undefined {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (variables.names.length > 0) {
    parts.push(
      hi
        ? `variables set हैं, सिर्फ़ नाम: ${cappedList(variables.names, AZURE_NAME_CAP, language)}`
        : `variables set, names only: ${cappedList(variables.names, AZURE_NAME_CAP, language)}`,
    );
  }
  if (variables.groups.length > 0) {
    parts.push(
      hi
        ? `variable groups: ${cappedList(variables.groups, AZURE_NAME_CAP, language)}`
        : `variable groups: ${cappedList(variables.groups, AZURE_NAME_CAP, language)}`,
    );
  }
  if (parts.length === 0) {
    return undefined;
  }
  return hi
    ? `${parts.join('; ')}। मैं variable values कभी नहीं पढ़ता।`
    : `${parts.join('; ')}. I never read variable values.`;
}

/** "Explain this azure pipeline" — triggers, pool, stages, variables. */
export function formatAzureExplain(
  text: string,
  language: AzureLanguage = 'en',
  fileName = 'azure-pipelines.yml',
  templates: AzureTemplateDoc[] = [],
): string {
  const hi = language === 'hi';
  const doc = parseRawDoc(text);
  if ('error' in doc) {
    return malformedSpoken(fileName, doc.error, doc.line, language);
  }
  const info = summarize(doc);
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `यह ${fileName} है, एक Azure Pipelines pipeline।`
      : `This is ${fileName}, an Azure Pipelines pipeline.`,
  );
  const pipelineName = spokenSafe(scalarOf(child(doc.root, 'name')));
  if (pipelineName) {
    sentences.push(
      hi
        ? `Pipeline का नाम ${pipelineName} है।`
        : `The pipeline is named ${pipelineName}.`,
    );
  }
  sentences.push(triggerClause(doc.root, 'trigger', language));
  sentences.push(triggerClause(doc.root, 'pr', language));
  const schedules = schedulesClause(doc.root, language);
  if (schedules) {
    sentences.push(schedules);
  }
  const pool = poolClause(child(doc.root, 'pool'), language);
  sentences.push(
    pool
      ? hi
        ? `Default pool: ${pool}।`
        : `The default pool: ${pool}.`
      : hi
        ? 'कोई default pool नहीं लिखा है।'
        : 'No default pool is written.',
  );
  if (doc.stages.length > 0) {
    const stageCounts = doc.stages.map((stage) =>
      stage.summary.kind === 'template'
        ? hi
          ? `template ${stage.summary.name}`
          : `template ${stage.summary.name}`
        : hi
          ? `${stage.summary.name} (${stage.summary.jobCount} jobs)`
          : `${stage.summary.name} (${stage.summary.jobCount} ${stage.summary.jobCount === 1 ? 'job' : 'jobs'})`,
    );
    sentences.push(
      hi
        ? `इसमें ${doc.stages.length} stages हैं, इस क्रम में: ${stageCounts.join(', ')}।`
        : `It has ${doc.stages.length} ${doc.stages.length === 1 ? 'stage' : 'stages'}, in order: ${stageCounts.join(', ')}.`,
    );
  } else if (doc.jobs.length > 0) {
    sentences.push(
      hi
        ? `कोई stages नहीं हैं; इसमें ${doc.jobs.length} jobs हैं: ${cappedList(info.jobs.map((job) => job.name), AZURE_NAME_CAP, language)}।`
        : `There are no stages; it has ${doc.jobs.length} ${doc.jobs.length === 1 ? 'job' : 'jobs'}: ${cappedList(info.jobs.map((job) => job.name), AZURE_NAME_CAP, language)}.`,
    );
  } else if (doc.implicitSteps.length > 0) {
    sentences.push(
      hi
        ? `कोई stages या jobs नहीं हैं; root steps एक ही implicit job की तरह चलते हैं, ${doc.implicitSteps.length} steps के साथ।`
        : `There are no stages or jobs; the root steps run as a single implicit job, with ${doc.implicitSteps.length} ${doc.implicitSteps.length === 1 ? 'step' : 'steps'}.`,
    );
  } else {
    sentences.push(
      hi
        ? 'इसमें कोई stages, jobs या steps नहीं दिखे।'
        : 'I can see no stages, jobs or steps in it.',
    );
  }
  const parameters = child(doc.root, 'parameters');
  if (parameters?.valueKind === 'array' && parameters.children.length > 0) {
    const names = parameters.children
      .map((item) => scalarOf(child(item, 'name')))
      .filter((name): name is string => Boolean(name));
    if (names.length > 0) {
      sentences.push(
        hi
          ? `Parameters, सिर्फ़ नाम: ${cappedList(names, AZURE_NAME_CAP, language)}।`
          : `Parameters, names only: ${cappedList(names, AZURE_NAME_CAP, language)}.`,
      );
    }
  }
  const variables = variablesSentence(
    variablesOf(child(doc.root, 'variables')),
    language,
  );
  if (variables) {
    sentences.push(hi ? `ऊपर के स्तर पर ${variables}` : `At the top level, ${variables}`);
  }
  if (info.templateRefs.length > 0) {
    sentences.push(
      hi
        ? `Templates: ${templateClauses(info, templates, language).join('; ')}।`
        : `Templates: ${templateClauses(info, templates, language).join('; ')}.`,
    );
  }
  if (info.variableReferences.length > 0) {
    sentences.push(
      hi
        ? `Variable references नाम से बताए गए हैं, खोले नहीं गए: ${cappedList(info.variableReferences, AZURE_NAME_CAP, language)}।`
        : `Variable references are named, not expanded: ${cappedList(info.variableReferences, AZURE_NAME_CAP, language)}.`,
    );
  }
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

function describeJob(
  job: RawJob,
  language: AzureLanguage,
): string {
  const hi = language === 'hi';
  const { summary } = job;
  if (summary.kind === 'template') {
    return hi
      ? `template job ${summary.name}${summary.stage ? `, stage ${summary.stage} में` : ''}.`
      : `Template job ${summary.name}${summary.stage ? `, in stage ${summary.stage}` : ''}.`;
  }
  const parts: string[] = [
    hi
      ? `${summary.kind === 'deployment' ? 'deployment job' : 'job'} ${summary.name}${summary.displayName ? ` (${summary.displayName})` : ''}${summary.stage ? `, stage ${summary.stage}` : ''}`
      : `${summary.kind === 'deployment' ? 'Deployment job' : 'Job'} ${summary.name}${summary.displayName ? ` (${summary.displayName})` : ''}${summary.stage ? `, stage ${summary.stage}` : ''}`,
  ];
  if (summary.environment) {
    parts.push(
      hi
        ? `environment ${summary.environment} के लिए`
        : `for environment ${summary.environment}`,
    );
  }
  const depends = dependsOnOf(job.node);
  if (depends !== undefined) {
    parts.push(
      depends.length > 0
        ? hi
          ? `dependsOn: ${cappedList(depends, 6, language)}`
          : `depends on ${cappedList(depends, 6, language)}`
        : hi
          ? 'dependsOn खाली है, इसलिए किसी का इंतज़ार नहीं करता'
          : 'dependsOn is empty, so it waits for nothing',
    );
  }
  const condition = conditionClause(job.node, language);
  if (condition) {
    parts.push(condition);
  }
  const matrix = matrixClause(job.node, language);
  if (matrix) {
    parts.push(matrix);
  }
  return `${parts.join(', ')}.`;
}

/** "List azure jobs" — stage/job names, dependsOn, condition, matrix. */
export function formatAzureJobs(
  text: string,
  language: AzureLanguage = 'en',
  fileName = 'azure-pipelines.yml',
  templates: AzureTemplateDoc[] = [],
): string {
  const hi = language === 'hi';
  const doc = parseRawDoc(text);
  if ('error' in doc) {
    return malformedSpoken(fileName, doc.error, doc.line, language);
  }
  const info = summarize(doc);
  const jobs = allJobs(doc);
  const sentences: string[] = [];
  if (jobs.length === 0 && doc.implicitSteps.length > 0) {
    sentences.push(
      hi
        ? `इस Azure pipeline में कोई jobs घोषित नहीं हैं; root steps एक ही implicit job की तरह चलते हैं, ${doc.implicitSteps.length} steps के साथ।`
        : `This Azure pipeline declares no jobs; the root steps run as a single implicit job, with ${doc.implicitSteps.length} ${doc.implicitSteps.length === 1 ? 'step' : 'steps'}.`,
    );
  } else {
    sentences.push(
      hi
        ? `इस Azure pipeline में ${jobs.length} jobs हैं${doc.stages.length > 0 ? `, ${doc.stages.length} stages में` : ''}।`
        : `This Azure pipeline has ${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}${doc.stages.length > 0 ? `, in ${doc.stages.length} ${doc.stages.length === 1 ? 'stage' : 'stages'}` : ''}.`,
    );
  }
  let spoken = 0;
  for (const stage of doc.stages) {
    if (spoken >= AZURE_JOB_CAP) {
      break;
    }
    if (stage.summary.kind === 'template') {
      sentences.push(
        hi
          ? `Stage template ${stage.summary.name}, सिर्फ़ नाम बताया।`
          : `Stage template ${stage.summary.name}, named only.`,
      );
      continue;
    }
    const stageDepends = dependsOnOf(stage.node);
    const stageCondition = conditionClause(stage.node, language);
    const stageParts: string[] = [];
    if (stageDepends !== undefined) {
      stageParts.push(
        stageDepends.length > 0
          ? hi
            ? `dependsOn: ${cappedList(stageDepends, 6, language)}`
            : `depends on ${cappedList(stageDepends, 6, language)}`
          : hi
            ? 'dependsOn खाली है'
            : 'dependsOn is empty',
      );
    }
    if (stageCondition) {
      stageParts.push(stageCondition);
    }
    sentences.push(
      hi
        ? `Stage ${stage.summary.name}${stage.summary.displayName ? ` (${stage.summary.displayName})` : ''}${stageParts.length > 0 ? `, ${stageParts.join(', ')}` : ''}, ${stage.summary.jobCount} jobs:`
        : `Stage ${stage.summary.name}${stage.summary.displayName ? ` (${stage.summary.displayName})` : ''}${stageParts.length > 0 ? `, ${stageParts.join(', ')}` : ''}, ${stage.summary.jobCount} ${stage.summary.jobCount === 1 ? 'job' : 'jobs'}:`,
    );
    for (const job of stage.jobs) {
      if (spoken >= AZURE_JOB_CAP) {
        break;
      }
      sentences.push(describeJob(job, language));
      spoken += 1;
    }
  }
  for (const job of doc.jobs) {
    if (spoken >= AZURE_JOB_CAP) {
      break;
    }
    sentences.push(describeJob(job, language));
    spoken += 1;
  }
  if (jobs.length > AZURE_JOB_CAP) {
    sentences.push(
      hi
        ? `और बाकी ${jobs.length - AZURE_JOB_CAP} jobs हैं।`
        : `And ${jobs.length - AZURE_JOB_CAP} more jobs.`,
    );
  }
  if (info.templateRefs.length > 0 && jobs.some((job) => job.summary.kind === 'template')) {
    sentences.push(
      hi
        ? `Templates: ${templateClauses(info, templates, language).join('; ')}।`
        : `Templates: ${templateClauses(info, templates, language).join('; ')}.`,
    );
  }
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

interface ScriptSummary {
  count: number;
  programs: string[];
}

function scriptOf(value: string | undefined): ScriptSummary {
  if (!value) {
    return { count: 0, programs: [] };
  }
  const programs = value
    .split('\n')
    .map((line) => firstProgram(line))
    .filter((program): program is string => Boolean(program));
  return { count: programs.length, programs };
}

/** One step summarized; inputs and full scripts never spoken. */
function describeStep(step: DataNode, language: AzureLanguage): string {
  const hi = language === 'hi';
  if (step.valueKind !== 'object') {
    return hi ? 'एक step' : 'a step';
  }
  const displayName = spokenSafe(scalarOf(child(step, 'displayName')));
  let detail: string;
  const task = scalarOf(child(step, 'task'));
  const scriptKey = ['script', 'bash', 'pwsh', 'powershell'].find(
    (key) => child(step, key) !== undefined,
  );
  const template = scalarOf(child(step, 'template'));
  const checkout = scalarOf(child(step, 'checkout'));
  if (task) {
    detail = hi
      ? `task ${spokenTaskName(task)}`
      : `task ${spokenTaskName(task)}`;
  } else if (scriptKey) {
    const script = scriptOf(scalarOf(child(step, scriptKey)));
    const kind =
      scriptKey === 'script'
        ? hi
          ? 'script step'
          : 'a script step'
        : hi
          ? `${scriptKey} step`
          : `a ${scriptKey} step`;
    detail =
      script.count > 0
        ? hi
          ? `${kind}, ${script.count} commands, शुरुआत इनसे: ${cappedList(script.programs, 6, language)}`
          : `${kind} with ${script.count} ${script.count === 1 ? 'command' : 'commands'}, starting with: ${cappedList(script.programs, 6, language)}`
        : hi
          ? `${kind}, कोई command नहीं दिखा`
          : `${kind} with no commands I can see`;
  } else if (template) {
    detail = hi
      ? `template ${spokenSafe(template) ?? template}`
      : `template ${spokenSafe(template) ?? template}`;
  } else if (checkout) {
    detail = hi
      ? `checkout ${spokenSafe(checkout) ?? checkout}`
      : `checkout ${spokenSafe(checkout) ?? checkout}`;
  } else {
    const key = step.children
      .map((entry) => entry.key)
      .find(
        (entry) =>
          entry &&
          !['displayName', 'condition', 'enabled', 'name', 'inputs'].includes(
            entry,
          ),
      );
    detail = key
      ? hi
        ? `${key} step`
        : `a ${key} step`
      : hi
        ? 'एक step'
        : 'a step';
  }
  const condition = child(step, 'condition')
    ? hi
      ? ', condition के साथ'
      : ', with a condition'
    : '';
  return displayName
    ? `'${displayName}' (${detail}${condition})`
    : `${detail}${condition}`;
}

/** Steps of a job, including deployment strategy phases. */
function stepsOf(job: RawJob): { label?: string; steps: DataNode[] }[] {
  const groups: { label?: string; steps: DataNode[] }[] = [];
  const steps = child(job.node, 'steps');
  if (steps?.valueKind === 'array') {
    groups.push({ steps: steps.children });
  }
  const strategy = child(job.node, 'strategy');
  if (strategy?.valueKind === 'object') {
    for (const kind of strategy.children) {
      if (!kind.key || kind.valueKind !== 'object') {
        continue;
      }
      for (const phase of kind.children) {
        if (!phase.key || phase.valueKind !== 'object') {
          continue;
        }
        const phaseSteps = child(phase, 'steps');
        if (phaseSteps?.valueKind === 'array') {
          groups.push({
            label: `${kind.key} ${phase.key}`,
            steps: phaseSteps.children,
          });
        }
        // on: { failure: { steps: [...] }, success: {...} }
        for (const hook of phase.children) {
          if (hook.valueKind !== 'object') {
            continue;
          }
          const hookSteps = child(hook, 'steps');
          if (hookSteps?.valueKind === 'array') {
            groups.push({
              label: `${kind.key} ${phase.key} ${hook.key ?? ''}`.trim(),
              steps: hookSteps.children,
            });
          }
        }
      }
    }
  }
  return groups;
}

/** Find a job by spoken name: exact, then separator-insensitive. */
function findJob(doc: RawDoc, wanted: string): RawJob[] {
  const jobs = allJobs(doc);
  const exact = jobs.filter((job) => job.summary.name === wanted);
  if (exact.length > 0) {
    return exact;
  }
  const fold = (value: string): string =>
    value.toLowerCase().replace(/[\s_-]+/g, '');
  const folded = fold(wanted);
  const byFold = jobs.filter((job) => fold(job.summary.name) === folded);
  if (byFold.length > 0) {
    return byFold;
  }
  const lower = wanted.toLowerCase();
  return jobs.filter(
    (job) => job.summary.displayName?.toLowerCase() === lower,
  );
}

/** "What does the azure build job do" — one job in detail. */
export function formatAzureJob(
  text: string,
  wanted: string,
  language: AzureLanguage = 'en',
  fileName = 'azure-pipelines.yml',
  templates: AzureTemplateDoc[] = [],
): string {
  const hi = language === 'hi';
  const doc = parseRawDoc(text);
  if ('error' in doc) {
    return malformedSpoken(fileName, doc.error, doc.line, language);
  }
  const info = summarize(doc);
  const name = wanted.trim();
  if (!name) {
    return hi
      ? `किस job के बारे में बताऊँ? Jobs हैं: ${cappedList(info.jobs.map((job) => job.name), AZURE_NAME_CAP, language)}।`
      : `Which job should I explain? The jobs are: ${cappedList(info.jobs.map((job) => job.name), AZURE_NAME_CAP, language)}.`;
  }
  const matches = findJob(doc, name);
  if (matches.length === 0) {
    return hi
      ? `${fileName} में ${name} नाम का कोई job नहीं मिला। Jobs हैं: ${cappedList(info.jobs.map((job) => job.name), AZURE_NAME_CAP, language)}। मैंने कोई pipeline नहीं चलाया।`
      : `I could not find a job called ${name} in ${fileName}. The jobs are: ${cappedList(info.jobs.map((job) => job.name), AZURE_NAME_CAP, language)}. I did not trigger a pipeline.`;
  }
  if (matches.length > 1) {
    return hi
      ? `${name} से कई jobs मिलते हैं: ${cappedList(matches.map((job) => `${job.summary.name}${job.summary.stage ? ` (stage ${job.summary.stage})` : ''}`), AZURE_NAME_CAP, language)}। पूरा नाम बताइए।`
      : `${name} matches more than one job: ${cappedList(matches.map((job) => `${job.summary.name}${job.summary.stage ? ` (stage ${job.summary.stage})` : ''}`), AZURE_NAME_CAP, language)}. Say the full name.`;
  }
  const job = matches[0];
  const { summary } = job;
  const sentences: string[] = [];
  sentences.push(describeJob(job, language));

  if (summary.kind === 'template') {
    const docForTemplate = templates.find(
      (item) => item.name === summary.name,
    );
    sentences.push(
      docForTemplate?.text !== undefined
        ? hi
          ? `यह template ${templateContents(docForTemplate.text, language)}; उसके jobs इस file में मिलाए नहीं गए हैं।`
          : `That template was ${templateContents(docForTemplate.text, language)}; its jobs are not merged into this file.`
        : hi
          ? 'Template के अंदर के jobs इस file में मिलाए नहीं गए हैं।'
          : 'The jobs inside that template are not merged into this file.',
    );
    sentences.push(readOnlyTail(language));
    return sentences.join(' ');
  }

  const stage = doc.stages.find(
    (entry) => entry.summary.name === summary.stage,
  );
  const pool =
    poolClause(child(job.node, 'pool'), language) ??
    poolClause(child(stage?.node, 'pool'), language) ??
    poolClause(child(doc.root, 'pool'), language);
  sentences.push(
    pool
      ? hi
        ? `इसका pool: ${pool}।`
        : `Its pool: ${pool}.`
      : hi
        ? 'कोई pool नहीं लिखा है।'
        : 'No pool is written for it.',
  );

  const timeout = scalarOf(child(job.node, 'timeoutInMinutes'));
  if (timeout) {
    sentences.push(
      hi
        ? `Timeout ${timeout} minutes है।`
        : `Its timeout is ${timeout} minutes.`,
    );
  }
  if (scalarOf(child(job.node, 'continueOnError')) === 'true') {
    sentences.push(
      hi
        ? 'continueOnError true है, इसलिए इसके fail होने से pipeline नहीं रुकेगी।'
        : 'continueOnError is true, so its failure will not fail the pipeline.',
    );
  }

  const jobVariables = variablesOf(child(job.node, 'variables'));
  const rootVariables = variablesOf(child(doc.root, 'variables'));
  const combined: VariablesInfo = {
    names: [...new Set([...rootVariables.names, ...jobVariables.names])],
    groups: [...new Set([...rootVariables.groups, ...jobVariables.groups])],
    templates: [],
  };
  const variables = variablesSentence(combined, language);
  if (variables) {
    sentences.push(variables.charAt(0).toUpperCase() + variables.slice(1));
  }

  const groups = stepsOf(job);
  const totalSteps = groups.reduce(
    (sum, group) => sum + group.steps.length,
    0,
  );
  if (totalSteps === 0) {
    sentences.push(
      hi ? 'कोई steps नहीं दिखे।' : 'No steps are set that I can see.',
    );
  } else {
    let remaining = AZURE_STEP_CAP;
    for (const group of groups) {
      if (remaining <= 0) {
        break;
      }
      const shown = group.steps.slice(0, remaining);
      remaining -= shown.length;
      const described = shown.map((step) => describeStep(step, language));
      sentences.push(
        group.label
          ? hi
            ? `${group.label} steps (${group.steps.length}): ${described.join('; ')}।`
            : `${group.label} steps (${group.steps.length}): ${described.join('; ')}.`
          : hi
            ? `इसमें ${totalSteps} steps हैं: ${described.join('; ')}।`
            : `It has ${totalSteps} ${totalSteps === 1 ? 'step' : 'steps'}: ${described.join('; ')}.`,
      );
    }
    if (totalSteps > AZURE_STEP_CAP) {
      sentences.push(
        hi
          ? `और बाकी ${totalSteps - AZURE_STEP_CAP} steps हैं।`
          : `And ${totalSteps - AZURE_STEP_CAP} more steps.`,
      );
    }
    sentences.push(
      hi
        ? 'पूरी script lines और task inputs मैं कभी नहीं पढ़ता।'
        : 'I never read full script lines or task inputs aloud.',
    );
  }

  const references = variableReferencesOf(job.node);
  if (references.length > 0) {
    sentences.push(
      hi
        ? `इस job में variable references नाम से बताए गए हैं, खोले नहीं गए: ${cappedList(references, AZURE_NAME_CAP, language)}।`
        : `Variable references in this job are named, not expanded: ${cappedList(references, AZURE_NAME_CAP, language)}.`,
    );
  }
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

export function formatAzureNoFile(
  openName: string | undefined,
  language: AzureLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `${openName} के पास या workspace root तक कोई azure-pipelines.yml नहीं मिली, इसलिए Azure pipeline नहीं पढ़ सकता। मैंने कोई pipeline नहीं चलाया।`
      : 'कोई azure-pipelines.yml नहीं मिली, इसलिए Azure pipeline नहीं पढ़ सकता। पहले workspace खोलिए। मैंने कोई pipeline नहीं चलाया।';
  }
  return openName
    ? `I could not find an azure-pipelines.yml beside ${openName} or walking up to the workspace root, so I cannot read the Azure pipeline. I did not trigger a pipeline.`
    : 'I could not find an azure-pipelines.yml, so I cannot read the Azure pipeline. Open a workspace first. I did not trigger a pipeline.';
}

export function formatAzureTooLarge(
  fileName: string,
  language: AzureLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ा है, इसलिए मैं उसे आधा नहीं पढ़ूँगा। मैंने कोई pipeline नहीं चलाया।`
    : `${fileName} is over one megabyte, so I will not half-read it. I did not trigger a pipeline.`;
}
