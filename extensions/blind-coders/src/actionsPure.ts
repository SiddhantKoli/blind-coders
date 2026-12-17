/**
 * GitHub Actions workflow reader — pure TypeScript, no VS Code
 * dependency (loop 19, FEATURE AU).
 *
 * A workflow file is nested YAML a sighted user scans by indentation;
 * a blind user hears a flat stream of lines and cannot tell at a
 * glance when it runs, which jobs exist, or what each job needs.
 * This module turns the open workflow into spoken answers: explain
 * the whole workflow, list its jobs, or say when it runs.
 *
 * Parsing reuses jsonNavPure's YAML scanner (parseDataDocument), so
 * quoted 'on', flow lists ([main, 'release/*']), block scalars and
 * malformed-YAML line numbers behave exactly as the JSON/YAML key
 * navigation does. Schedule crons are explained by cronPure, with
 * its GitHub Actions UTC warning. Nothing here runs a workflow,
 * calls an API, or edits anything.
 *
 * Secrets and env values are never spoken: `secrets.NAME`
 * references and env keys are collected by NAME only, and a step's
 * `run:` command is never read aloud (it can carry a token inline),
 * so an unnamed run step is just "a run step". Expressions
 * (${{ … }}) in names are spoken as "an expression", never expanded.
 */

import { explainCron, parseCron } from './cronPure';
import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';

export type ActionsLanguage = 'en' | 'hi';

export interface WorkflowTrigger {
  event: string;
  branches: string[];
  branchesIgnore: string[];
  tags: string[];
  tagsIgnore: string[];
  types: string[];
  paths: string[];
  pathsIgnore: string[];
  /** Schedule cron expressions, in file order. */
  crons: string[];
  /** workflow_dispatch / workflow_call input names. */
  inputs: string[];
  /** workflow_call secret names declared by the callee. */
  secretNames: string[];
}

export interface WorkflowMatrix {
  axes: Array<{ name: string; values: string[] }>;
  /** Product of the axis sizes, when every axis is a list. */
  combinations?: number;
  includeCount: number;
  excludeCount: number;
}

export interface WorkflowJob {
  id: string;
  name?: string;
  runsOn: string[];
  needs: string[];
  stepCount: number;
  /** Named steps and `uses:` steps, capped when spoken. */
  stepNames: string[];
  /** Steps with neither a name nor a uses (usually run: steps). */
  unnamedSteps: number;
  /** Reusable-workflow path/URL when the job calls one. */
  uses?: string;
  matrix?: WorkflowMatrix;
  /** Spoken permissions for this job, when declared. */
  permissions?: string;
}

export interface WorkflowInfo {
  name?: string;
  triggers: WorkflowTrigger[];
  jobs: WorkflowJob[];
  /** Spoken top-level permissions, when declared. */
  permissions?: string;
  /** Env variable names only (top, job and step level), deduped. */
  envNames: string[];
  /** Secret names referenced anywhere, deduped. Never values. */
  secretNames: string[];
  /** True when a job passes `secrets: inherit`. */
  secretsInherit: boolean;
}

export type WorkflowParse =
  | { ok: true; info: WorkflowInfo }
  | {
      ok: false;
      kind: 'malformed' | 'not-workflow';
      error: string;
      /** 0-based line for malformed YAML, when known. */
      line?: number;
    };

export const JOB_CAP = 10;
export const STEP_NAME_CAP = 6;
export const NAME_LIST_CAP = 12;
export const FILTER_CAP = 6;

/** True for .github/workflows/*.yml|yaml (either slash style). */
export function isWorkflowFilePath(fileName: string): boolean {
  const normalized = fileName.replace(/\\/g, '/').toLowerCase();
  return /(?:^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(normalized);
}

/** True for a .yml/.yaml file name. */
export function isYamlFileName(fileName: string): boolean {
  return /\.ya?ml$/i.test(fileName);
}

function child(node: DataNode | undefined, key: string): DataNode | undefined {
  return node?.children.find((entry) => entry.key === key);
}

function scalarOf(node: DataNode | undefined): string | undefined {
  if (!node || node.valueKind === 'object' || node.valueKind === 'array') {
    return undefined;
  }
  const value = node.scalar?.trim();
  return value && value !== 'null' && value !== '~' ? value : undefined;
}

/** A scalar-or-list YAML value as a list of spoken strings. */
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
 * A name safe to speak: expressions collapse to "an expression"
 * (their contents are never expanded or read), length is capped.
 */
function spokenName(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned = value
    .replace(/\$\{\{[\s\S]*?\}\}/g, 'an expression')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return undefined;
  }
  return cleaned.length > 80 ? `${cleaned.slice(0, 80)}…` : cleaned;
}

function spokenList(values: string[]): string[] {
  return values
    .map((value) => spokenName(value))
    .filter((value): value is string => Boolean(value));
}

/** Permissions node as spoken text: pairs, a scalar, or empty {}. */
function describePermissions(
  node: DataNode | undefined,
): string | undefined {
  if (!node) {
    return undefined;
  }
  const scalar = scalarOf(node);
  if (scalar) {
    return spokenName(scalar);
  }
  if (node.valueKind === 'object') {
    if (node.children.length === 0) {
      return 'none (empty)';
    }
    return node.children
      .map((entry) => `${entry.key} ${scalarOf(entry) ?? 'set'}`)
      .join(', ');
  }
  return undefined;
}

function parseTrigger(event: string, node: DataNode): WorkflowTrigger {
  const trigger: WorkflowTrigger = {
    event,
    branches: [],
    branchesIgnore: [],
    tags: [],
    tagsIgnore: [],
    types: [],
    paths: [],
    pathsIgnore: [],
    crons: [],
    inputs: [],
    secretNames: [],
  };
  if (node.valueKind !== 'object') {
    return trigger;
  }
  trigger.branches = spokenList(stringList(child(node, 'branches')));
  trigger.branchesIgnore = spokenList(
    stringList(child(node, 'branches-ignore')),
  );
  trigger.tags = spokenList(stringList(child(node, 'tags')));
  trigger.tagsIgnore = spokenList(stringList(child(node, 'tags-ignore')));
  trigger.types = spokenList(stringList(child(node, 'types')));
  trigger.paths = spokenList(stringList(child(node, 'paths')));
  trigger.pathsIgnore = spokenList(stringList(child(node, 'paths-ignore')));
  const inputs = child(node, 'inputs');
  if (inputs?.valueKind === 'object') {
    trigger.inputs = inputs.children
      .map((entry) => entry.key)
      .filter((key): key is string => Boolean(key));
  }
  const secrets = child(node, 'secrets');
  if (secrets?.valueKind === 'object') {
    trigger.secretNames = secrets.children
      .map((entry) => entry.key)
      .filter((key): key is string => Boolean(key));
  }
  return trigger;
}

function parseTriggers(onNode: DataNode): WorkflowTrigger[] {
  const triggers: WorkflowTrigger[] = [];
  const addScalar = (event: string | undefined) => {
    if (event) {
      triggers.push(parseTrigger(event, onNode));
    }
  };
  if (onNode.valueKind === 'array') {
    for (const entry of onNode.children) {
      addScalar(scalarOf(entry));
    }
    return triggers;
  }
  if (onNode.valueKind !== 'object') {
    addScalar(scalarOf(onNode));
    return triggers;
  }
  for (const entry of onNode.children) {
    if (!entry.key) {
      continue;
    }
    if (entry.key === 'schedule' && entry.valueKind === 'array') {
      const trigger = parseTrigger('schedule', entry);
      trigger.crons = entry.children
        .map((item) => scalarOf(child(item, 'cron')))
        .filter((cron): cron is string => Boolean(cron));
      triggers.push(trigger);
      continue;
    }
    triggers.push(parseTrigger(entry.key, entry));
  }
  return triggers;
}

function parseMatrix(job: DataNode): WorkflowMatrix | undefined {
  const matrix = child(child(job, 'strategy'), 'matrix');
  if (!matrix || matrix.valueKind !== 'object') {
    return undefined;
  }
  const axes: WorkflowMatrix['axes'] = [];
  let includeCount = 0;
  let excludeCount = 0;
  let combinations: number | undefined = 1;
  for (const entry of matrix.children) {
    if (!entry.key) {
      continue;
    }
    if (entry.key === 'include' || entry.key === 'exclude') {
      const count =
        entry.valueKind === 'array' ? entry.children.length : 0;
      if (entry.key === 'include') {
        includeCount = count;
      } else {
        excludeCount = count;
      }
      continue;
    }
    const values = spokenList(stringList(entry));
    axes.push({ name: entry.key, values });
    if (entry.valueKind === 'array' && values.length > 0) {
      combinations =
        combinations === undefined
          ? undefined
          : combinations * values.length;
    } else {
      combinations = undefined;
    }
  }
  if (axes.length === 0 && includeCount === 0 && excludeCount === 0) {
    return undefined;
  }
  return {
    axes,
    combinations: axes.length > 0 ? combinations : undefined,
    includeCount,
    excludeCount,
  };
}

/** A uses: value spoken short: a pinned commit SHA is dropped. */
function spokenUses(value: string | undefined): string | undefined {
  const cleaned = spokenName(value);
  if (!cleaned) {
    return undefined;
  }
  return cleaned.replace(/@[0-9a-f]{40}$/i, ' (pinned by commit)');
}

function parseJob(id: string, node: DataNode): WorkflowJob {
  const job: WorkflowJob = {
    id,
    name: spokenName(scalarOf(child(node, 'name'))),
    runsOn: [],
    needs: spokenList(stringList(child(node, 'needs'))),
    stepCount: 0,
    stepNames: [],
    unnamedSteps: 0,
    uses: spokenUses(scalarOf(child(node, 'uses'))),
    matrix: parseMatrix(node),
    permissions: describePermissions(child(node, 'permissions')),
  };
  const runsOn = child(node, 'runs-on');
  if (runsOn?.valueKind === 'object') {
    // Self-hosted runner group form: {group: …, labels: […]}.
    const group = spokenName(scalarOf(child(runsOn, 'group')));
    const labels = spokenList(stringList(child(runsOn, 'labels')));
    job.runsOn = [
      ...(group ? [`runner group ${group}`] : []),
      ...labels,
    ];
  } else {
    job.runsOn = spokenList(stringList(runsOn));
  }
  const steps = child(node, 'steps');
  if (steps?.valueKind === 'array') {
    job.stepCount = steps.children.length;
    for (const step of steps.children) {
      const name = spokenName(scalarOf(child(step, 'name')));
      const uses = spokenUses(scalarOf(child(step, 'uses')));
      if (name) {
        job.stepNames.push(name);
      } else if (uses) {
        job.stepNames.push(`uses ${uses}`);
      } else {
        // A run: step — its command is never read aloud.
        job.unnamedSteps += 1;
      }
    }
  }
  return job;
}

/** Env names from one env: mapping (values discarded unread). */
function envNamesOf(node: DataNode | undefined, into: Set<string>): void {
  if (node?.valueKind !== 'object') {
    return;
  }
  for (const entry of node.children) {
    if (entry.key) {
      into.add(entry.key);
    }
  }
}

/**
 * Secret names referenced in any scalar in the tree
 * (secrets.NAME and secrets['NAME'] forms). Comments never reach
 * the tree, so a comment mentioning a secret is not counted.
 */
function collectSecretNames(root: DataNode, into: Set<string>): void {
  const walk = (node: DataNode): void => {
    if (node.scalar) {
      for (const match of node.scalar.matchAll(
        /\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)/g,
      )) {
        into.add(match[1]);
      }
      for (const match of node.scalar.matchAll(
        /\bsecrets\[\s*['"]([^'"]+)['"]\s*\]/g,
      )) {
        into.add(match[1]);
      }
    }
    node.children.forEach(walk);
  };
  walk(root);
}

/**
 * Parse a workflow document. Refuses honestly: malformed YAML (with
 * its line), or YAML that is not a workflow (no top-level `on:` and
 * `jobs:` — a docker-compose or config file is never described as
 * a workflow). An unquoted `on:` is the key "on" to the scanner;
 * a `true:` key is also accepted, since YAML 1.1 parsers read the
 * unquoted word that way and some files are written for them.
 */
export function parseWorkflow(text: string): WorkflowParse {
  const parsed = parseDataDocument(text, 'yaml');
  if (!parsed.ok) {
    return {
      ok: false,
      kind: 'malformed',
      error: parsed.error,
      line: parsed.line,
    };
  }
  const root = parsed.root;
  if (root.valueKind !== 'object') {
    return {
      ok: false,
      kind: 'not-workflow',
      error: 'the top level is not a mapping',
    };
  }
  const onNodes = root.children.filter(
    (entry) => entry.key === 'on' || entry.key === 'true',
  );
  const jobsNode = child(root, 'jobs');
  if (onNodes.length === 0 || !jobsNode) {
    const missing = [
      ...(onNodes.length === 0 ? ['on'] : []),
      ...(!jobsNode ? ['jobs'] : []),
    ];
    return {
      ok: false,
      kind: 'not-workflow',
      error: `no top-level ${missing.join(' or ')} key`,
    };
  }
  if (jobsNode.valueKind !== 'object' || jobsNode.children.length === 0) {
    return {
      ok: false,
      kind: 'malformed',
      error: 'jobs is not a mapping of job names',
      line: jobsNode.line,
    };
  }
  const triggers = onNodes.flatMap((node) => parseTriggers(node));
  if (triggers.length === 0) {
    return {
      ok: false,
      kind: 'malformed',
      error: 'on declares no trigger event',
      line: onNodes[0].line,
    };
  }
  const jobs: WorkflowJob[] = [];
  for (const entry of jobsNode.children) {
    if (!entry.key) {
      continue;
    }
    if (entry.valueKind !== 'object') {
      return {
        ok: false,
        kind: 'malformed',
        error: `job "${entry.key}" is not a mapping`,
        line: entry.line,
      };
    }
    jobs.push(parseJob(entry.key, entry));
  }

  const envNames = new Set<string>();
  envNamesOf(child(root, 'env'), envNames);
  let secretsInherit = false;
  const secretNames = new Set<string>();
  for (const entry of jobsNode.children) {
    envNamesOf(child(entry, 'env'), envNames);
    const steps = child(entry, 'steps');
    if (steps?.valueKind === 'array') {
      for (const step of steps.children) {
        envNamesOf(child(step, 'env'), envNames);
      }
    }
    const jobSecrets = child(entry, 'secrets');
    if (scalarOf(jobSecrets) === 'inherit') {
      secretsInherit = true;
    } else if (jobSecrets?.valueKind === 'object') {
      // Reusable-workflow call: the keys are the secret names the
      // callee receives; their values are references, never read.
      for (const secret of jobSecrets.children) {
        if (secret.key) {
          secretNames.add(secret.key);
        }
      }
    }
  }
  collectSecretNames(root, secretNames);
  for (const trigger of triggers) {
    trigger.secretNames.forEach((name) => secretNames.add(name));
  }

  return {
    ok: true,
    info: {
      name: spokenName(scalarOf(child(root, 'name'))),
      triggers,
      jobs,
      permissions: describePermissions(child(root, 'permissions')),
      envNames: [...envNames],
      secretNames: [...secretNames],
      secretsInherit,
    },
  };
}

function joinSpoken(items: string[], language: ActionsLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

/** A capped spoken list: first `cap` named, the rest counted. */
function cappedList(
  items: string[],
  cap: number,
  language: ActionsLanguage,
): string {
  if (items.length <= cap) {
    return joinSpoken(items, language);
  }
  const rest = items.length - cap;
  const tail =
    language === 'hi' ? `और बाकी ${rest}` : `and ${rest} more`;
  return `${items.slice(0, cap).join(', ')}, ${tail}`;
}

function filterClause(
  label: string,
  values: string[],
  language: ActionsLanguage,
): string {
  return values.length > 0
    ? ` ${label} ${cappedList(values, FILTER_CAP, language)}`
    : '';
}

/** One trigger as a spoken clause (schedule crons handled apart). */
function describeTrigger(
  trigger: WorkflowTrigger,
  language: ActionsLanguage,
): string {
  const hi = language === 'hi';
  const branches = filterClause(
    hi
      ? 'branches पर'
      : trigger.event === 'pull_request' ||
          trigger.event === 'pull_request_target'
        ? 'targeting branches'
        : 'to branches',
    trigger.branches,
    language,
  );
  const branchesIgnore = filterClause(
    hi ? 'इन branches को छोड़कर' : 'except branches',
    trigger.branchesIgnore,
    language,
  );
  const tags = filterClause(
    hi ? 'tags पर' : 'on tags',
    trigger.tags,
    language,
  );
  const tagsIgnore = filterClause(
    hi ? 'इन tags को छोड़कर' : 'except tags',
    trigger.tagsIgnore,
    language,
  );
  const paths = filterClause(
    hi ? 'सिर्फ़ इन paths के बदलने पर' : 'only when these paths change:',
    trigger.paths,
    language,
  );
  const pathsIgnore = filterClause(
    hi ? 'इन paths को छोड़कर' : 'ignoring paths',
    trigger.pathsIgnore,
    language,
  );
  const types = filterClause(
    'types:',
    trigger.types,
    language,
  );
  const filters = `${branches}${branchesIgnore}${tags}${tagsIgnore}${paths}${pathsIgnore}`;
  switch (trigger.event) {
    case 'push':
      return hi ? `push पर${filters}` : `on push${filters}`;
    case 'pull_request':
    case 'pull_request_target':
      return hi
        ? `pull request पर${filters}${types ? ` (${types.trim()})` : ''}`
        : `on pull request${filters}${types ? ` (${types.trim()})` : ''}`;
    case 'schedule':
      return hi ? 'schedule पर' : 'on a schedule';
    case 'workflow_dispatch': {
      const inputs =
        trigger.inputs.length > 0
          ? hi
            ? `, inputs: ${cappedList(trigger.inputs, FILTER_CAP, language)}`
            : `, with inputs ${cappedList(trigger.inputs, FILTER_CAP, language)}`
          : '';
      return hi
        ? `हाथ से चलाने पर (workflow_dispatch)${inputs}`
        : `manually, from workflow dispatch${inputs}`;
    }
    case 'workflow_call': {
      const inputs =
        trigger.inputs.length > 0
          ? hi
            ? `, inputs: ${cappedList(trigger.inputs, FILTER_CAP, language)}`
            : `, with inputs ${cappedList(trigger.inputs, FILTER_CAP, language)}`
          : '';
      return hi
        ? `जब कोई दूसरा workflow इसे बुलाए (reusable)${inputs}`
        : `when another workflow calls it (reusable)${inputs}`;
    }
    default:
      return hi
        ? `${trigger.event} event पर${filters}${types ? ` (${types.trim()})` : ''}`
        : `on the ${trigger.event} event${filters}${types ? ` (${types.trim()})` : ''}`;
  }
}

/** Schedule sentences: each cron explained briefly, UTC noted. */
function scheduleSentences(
  info: WorkflowInfo,
  language: ActionsLanguage,
): string[] {
  const sentences: string[] = [];
  for (const trigger of info.triggers) {
    if (trigger.event !== 'schedule') {
      continue;
    }
    for (const cron of trigger.crons.slice(0, 3)) {
      const parsed = parseCron(cron);
      if (parsed.ok) {
        sentences.push(
          explainCron(parsed.schedule, language, {
            expression: cron,
            source: 'github',
          }),
        );
      } else {
        sentences.push(
          language === 'hi'
            ? `Schedule cron "${cron}" मैं समझ नहीं पाया: ${parsed.errorHi}`
            : `Schedule cron "${cron}" could not be explained: ${parsed.error}`,
        );
      }
    }
    if (trigger.crons.length > 3) {
      sentences.push(
        language === 'hi'
          ? `और ${trigger.crons.length - 3} schedule cron और हैं।`
          : `And ${trigger.crons.length - 3} more schedule crons.`,
      );
    }
    if (trigger.crons.length === 0) {
      sentences.push(
        language === 'hi'
          ? 'Schedule में कोई cron नहीं मिला।'
          : 'The schedule declares no cron.',
      );
    }
  }
  return sentences;
}

function describeMatrix(
  matrix: WorkflowMatrix,
  language: ActionsLanguage,
): string {
  const hi = language === 'hi';
  const axes = matrix.axes
    .slice(0, 4)
    .map(
      (axis) =>
        `${axis.name} (${cappedList(axis.values, FILTER_CAP, language)})`,
    );
  const extraAxes =
    matrix.axes.length > 4
      ? hi
        ? ` और ${matrix.axes.length - 4} और axes`
        : ` and ${matrix.axes.length - 4} more axes`
      : '';
  const combos =
    matrix.combinations !== undefined
      ? hi
        ? `: ${matrix.combinations} combinations`
        : `: ${matrix.combinations} combinations`
      : '';
  const include =
    matrix.includeCount > 0
      ? hi
        ? `, ${matrix.includeCount} include entries के साथ`
        : `, with ${matrix.includeCount} include ${matrix.includeCount === 1 ? 'entry' : 'entries'}`
      : '';
  const exclude =
    matrix.excludeCount > 0
      ? hi
        ? `, ${matrix.excludeCount} exclude entries के साथ`
        : `, with ${matrix.excludeCount} exclude ${matrix.excludeCount === 1 ? 'entry' : 'entries'}`
      : '';
  if (axes.length === 0) {
    // Include-only matrix: the entries themselves define the jobs.
    return hi
      ? `matrix: ${matrix.includeCount} include entries से${exclude}`
      : `matrix defined by ${matrix.includeCount} include ${matrix.includeCount === 1 ? 'entry' : 'entries'}${exclude}`;
  }
  return hi
    ? `matrix: ${axes.join(', ')}${extraAxes}${combos}${include}${exclude}`
    : `matrix over ${axes.join(', ')}${extraAxes}${combos}${include}${exclude}`;
}

/** One job as a spoken clause. */
function describeJob(
  job: WorkflowJob,
  language: ActionsLanguage,
  detailed: boolean,
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  const title = job.name && job.name !== job.id ? ` ("${job.name}")` : '';
  parts.push(hi ? `job ${job.id}${title}` : `Job ${job.id}${title}`);
  if (job.uses) {
    parts.push(
      hi
        ? `reusable workflow ${job.uses} को बुलाता है`
        : `calls the reusable workflow ${job.uses}`,
    );
  } else if (job.runsOn.length > 0) {
    parts.push(
      hi
        ? `${joinSpoken(job.runsOn, language)} पर चलता है`
        : `runs on ${joinSpoken(job.runsOn, language)}`,
    );
  } else {
    parts.push(
      hi ? 'runs-on नहीं दिखा' : 'has no runs-on I can see',
    );
  }
  if (job.needs.length > 0) {
    parts.push(
      hi
        ? `${joinSpoken(job.needs, language)} के बाद चलता है (needs)`
        : `needs ${joinSpoken(job.needs, language)} first`,
    );
  }
  if (job.matrix) {
    parts.push(describeMatrix(job.matrix, language));
  }
  if (!job.uses) {
    const steps = hi
      ? `${job.stepCount} steps`
      : `${job.stepCount} ${job.stepCount === 1 ? 'step' : 'steps'}`;
    if (detailed && job.stepNames.length > 0) {
      const unnamed =
        job.unnamedSteps > 0
          ? hi
            ? `, और ${job.unnamedSteps} बिना नाम वाले run steps`
            : `, plus ${job.unnamedSteps} unnamed run ${job.unnamedSteps === 1 ? 'step' : 'steps'}`
          : '';
      parts.push(
        `${steps}: ${cappedList(job.stepNames, STEP_NAME_CAP, language)}${unnamed}`,
      );
    } else if (detailed && job.unnamedSteps > 0) {
      parts.push(
        hi
          ? `${steps}, सब बिना नाम वाले run steps`
          : `${steps}, all unnamed run steps`,
      );
    } else {
      parts.push(steps);
    }
  }
  if (detailed && job.permissions) {
    parts.push(
      hi
        ? `permissions: ${job.permissions}`
        : `permissions: ${job.permissions}`,
    );
  }
  return parts.join(', ');
}

function jobSentences(
  info: WorkflowInfo,
  language: ActionsLanguage,
  detailed: boolean,
): string[] {
  const sentences = info.jobs
    .slice(0, JOB_CAP)
    .map((job) => `${describeJob(job, language, detailed)}.`);
  if (info.jobs.length > JOB_CAP) {
    sentences.push(
      language === 'hi'
        ? `और ${info.jobs.length - JOB_CAP} jobs और हैं।`
        : `And ${info.jobs.length - JOB_CAP} more jobs.`,
    );
  }
  return sentences;
}

/** "When does this workflow run" — triggers only. */
export function formatWorkflowTriggers(
  info: WorkflowInfo,
  language: ActionsLanguage = 'en',
): string {
  const hi = language === 'hi';
  const clauses = info.triggers.map((trigger) =>
    describeTrigger(trigger, language),
  );
  const head = hi
    ? `यह workflow चलता है: ${clauses.join('; ')}।`
    : `This workflow runs ${clauses.join('; ')}.`;
  return [head, ...scheduleSentences(info, language)].join(' ');
}

/** "What jobs are in this workflow" — the job list. */
export function formatWorkflowJobs(
  info: WorkflowInfo,
  language: ActionsLanguage = 'en',
): string {
  const hi = language === 'hi';
  const head = hi
    ? `इस workflow में ${info.jobs.length} ${info.jobs.length === 1 ? 'job है' : 'jobs हैं'}।`
    : `This workflow has ${info.jobs.length} ${info.jobs.length === 1 ? 'job' : 'jobs'}.`;
  return [head, ...jobSentences(info, language, false)].join(' ');
}

/** "Explain this workflow" — name, triggers, jobs, permissions, names. */
export function formatWorkflowExplain(
  info: WorkflowInfo,
  language: ActionsLanguage = 'en',
): string {
  const hi = language === 'hi';
  const sentences: string[] = [];
  sentences.push(
    info.name
      ? hi
        ? `Workflow "${info.name}"।`
        : `Workflow "${info.name}".`
      : hi
        ? 'इस workflow का कोई नाम नहीं है।'
        : 'This workflow has no name.',
  );
  sentences.push(formatWorkflowTriggers(info, language));
  sentences.push(
    hi
      ? `इसमें ${info.jobs.length} ${info.jobs.length === 1 ? 'job है' : 'jobs हैं'}।`
      : `It has ${info.jobs.length} ${info.jobs.length === 1 ? 'job' : 'jobs'}.`,
  );
  sentences.push(...jobSentences(info, language, true));
  if (info.permissions) {
    sentences.push(
      hi
        ? `Permissions: ${info.permissions}।`
        : `Permissions: ${info.permissions}.`,
    );
  }
  if (info.envNames.length > 0) {
    sentences.push(
      hi
        ? `Env variables set हैं, सिर्फ़ नाम: ${cappedList(info.envNames, NAME_LIST_CAP, language)}।`
        : `Environment variables set, names only: ${cappedList(info.envNames, NAME_LIST_CAP, language)}.`,
    );
  }
  if (info.secretNames.length > 0 || info.secretsInherit) {
    const names =
      info.secretNames.length > 0
        ? cappedList(info.secretNames, NAME_LIST_CAP, language)
        : '';
    const inherit = info.secretsInherit
      ? hi
        ? `${names ? ', और ' : ''}एक job सारे secrets inherit करता है`
        : `${names ? ', and ' : ''}one job inherits all secrets`
      : '';
    sentences.push(
      hi
        ? `Secrets का ज़िक्र है, सिर्फ़ नाम: ${names}${inherit}। मैं secret या env की values कभी नहीं पढ़ता।`
        : `Secrets referenced, names only: ${names}${inherit}. I never read secret or env values.`,
    );
  }
  return sentences.join(' ');
}

export function formatWorkflowNoEditor(
  language: ActionsLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है, इसलिए workflow नहीं पढ़ सकता। पहले .github/workflows वाली YAML file खोलिए।'
    : 'No file is open, so I cannot read a workflow. Open a YAML file from .github/workflows first.';
}

/** The open file is not YAML, or YAML without on + jobs. */
export function formatWorkflowNotWorkflow(
  fileName: string,
  language: ActionsLanguage = 'en',
  inWorkflowsDir = false,
): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  if (language === 'hi') {
    return inWorkflowsDir
      ? `${base} workflows folder में है, लेकिन इसमें top-level on और jobs दोनों नहीं मिले, इसलिए यह सही GitHub Actions workflow नहीं लगता। मैं अंदाज़ा नहीं लगाऊँगा।`
      : `${base} GitHub Actions workflow नहीं लगता: इसमें top-level on और jobs दोनों चाहिए। .github/workflows वाली YAML file खोलिए।`;
  }
  return inWorkflowsDir
    ? `${base} is in the workflows folder, but I could not find both a top-level on and jobs, so it does not look like a valid GitHub Actions workflow. I will not guess.`
    : `${base} does not look like a GitHub Actions workflow: a workflow needs both a top-level on and jobs. Open a YAML file from .github/workflows.`;
}

/** Malformed YAML, refused with its line instead of described. */
export function formatWorkflowMalformed(
  fileName: string,
  parsed: Extract<WorkflowParse, { ok: false }>,
  language: ActionsLanguage = 'en',
): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const line =
    parsed.line !== undefined
      ? language === 'hi'
        ? ` line ${parsed.line + 1} पर`
        : ` at line ${parsed.line + 1}`
      : '';
  return language === 'hi'
    ? `${base} का YAML सही नहीं है${line}: ${parsed.error}। पहले इसे ठीक कीजिए, फिर मैं workflow समझाऊँगा।`
    : `The YAML in ${base} is not valid${line}: ${parsed.error}. Fix that first and I will explain the workflow.`;
}
