/**
 * CircleCI config reader — pure TypeScript, no VS Code
 * dependency.
 *
 * The complement to the GitHub Actions, GitLab CI, Azure
 * Pipelines and Jenkins readers: a .circleci/config.yml is
 * nested YAML whose meaning lives in its indentation — which
 * orbs and executors it pulls in, which jobs sit in which
 * workflows (and what they require), what schedules trigger
 * them, and what a job's steps actually do. This module turns
 * that file into spoken answers: explain the config, list its
 * jobs, or explain one job.
 *
 * Parsing reuses jsonNavPure's YAML scanner
 * (parseDataDocument), the same focused-YAML approach as the
 * other CI readers, so flow lists, block scalars and
 * malformed-YAML line numbers behave exactly as JSON/YAML key
 * navigation does. No new dependency. YAML anchors and merge
 * keys are not resolved (same limit as the other readers),
 * and orbs are named with their versions, never fetched —
 * this is offline.
 *
 * Read-only and offline: a pipeline is never triggered,
 * nothing is fetched, and environment values are never
 * spoken — names only, whether they sit on the job, on a
 * docker image, or on a run step. A run step is summarized
 * as a command count plus the first program of each line
 * (and its name, when the author gave one); full commands
 * are never read aloud, so a token inline in a command
 * cannot leak. Cache keys are named as written, their
 * templates described but never expanded, and SSH key
 * fingerprints are counted, never spoken. Asked in Hindi,
 * answers are spoken in Hindi (Devanagari), job, workflow
 * and orb names staying as written in the file.
 */

import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';
import { firstProgram } from './gitlabCiPure';

export type CircleCiLanguage = 'en' | 'hi';

export interface CircleCiOrb {
  alias: string;
  /** e.g. circleci/node@7.1.0; undefined for an inline orb. */
  ref?: string;
  inline: boolean;
}

export interface CircleCiExecutor {
  name: string;
  dockerImages: string[];
  machineImage?: string;
  machine: boolean;
  macosXcode?: string;
  resourceClass?: string;
}

export interface CircleCiParameter {
  name: string;
  type?: string;
}

export interface CircleCiCommand {
  name: string;
  parameters: CircleCiParameter[];
  stepCount: number;
}

export interface CircleCiJobSummary {
  name: string;
  executorName?: string;
  dockerImages: string[];
  machineImage?: string;
  machine: boolean;
  macosXcode?: string;
  resourceClass?: string;
  parallelism?: string;
  workingDirectory?: string;
  environmentNames: string[];
  parameters: CircleCiParameter[];
  stepCount: number;
}

export interface CircleCiWorkflowJob {
  /** Job name as referenced (may be an orb job or approval). */
  name: string;
  /** Display name override (name:), when written. */
  displayName?: string;
  requires: string[];
  approval: boolean;
  contexts: string[];
  branchOnly: string[];
  branchIgnore: string[];
  tagOnly: string[];
  tagIgnore: string[];
  matrixParameters: string[];
}

export interface CircleCiTrigger {
  kind: string;
  cron?: string;
  branchOnly: string[];
  branchIgnore: string[];
}

export interface CircleCiWorkflow {
  name: string;
  jobs: CircleCiWorkflowJob[];
  triggers: CircleCiTrigger[];
  conditional: boolean;
}

export interface CircleCiInfo {
  version?: string;
  setup: boolean;
  orbs: CircleCiOrb[];
  executors: CircleCiExecutor[];
  commands: CircleCiCommand[];
  pipelineParameters: CircleCiParameter[];
  jobs: CircleCiJobSummary[];
  workflows: CircleCiWorkflow[];
  problems: string[];
}

export type CircleCiParse =
  | { ok: true; info: CircleCiInfo }
  | { ok: false; error: string; line?: number };

export const CIRCLECI_JOB_CAP = 12;
export const CIRCLECI_NAME_CAP = 10;
export const CIRCLECI_STEP_CAP = 14;
export const CIRCLECI_PROGRAM_CAP = 8;

/**
 * True for a .circleci/config.yml / .yaml path. The folder is
 * part of the identity: a config.yml anywhere else is not a
 * CircleCI config.
 */
export function isCircleCiConfigPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return /(?:^|\/)\.circleci\/config\.ya?ml$/i.test(normalized);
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
 * query strings and any credentials in a URL authority are
 * dropped, and the length is capped.
 */
function spokenSafe(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned = value
    .replace(/<<[^>]*>>/g, 'parameter')
    .replace(/\$\{[^}]*\}/g, 'variable')
    .replace(/\$[A-Za-z_][A-Za-z0-9_]*/g, 'variable')
    .replace(/(\/\/)[^/@\s]*@/g, '$1')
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

function joinSpoken(items: string[], language: CircleCiLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

function cappedList(
  items: string[],
  cap: number,
  language: CircleCiLanguage,
): string {
  if (items.length <= cap) {
    return joinSpoken(items, language);
  }
  const rest = items.length - cap;
  const tail = language === 'hi' ? `और बाकी ${rest}` : `and ${rest} more`;
  return `${items.slice(0, cap).join(', ')}, ${tail}`;
}

/** Environment variable NAMES from an environment: mapping. */
function environmentNamesOf(node: DataNode | undefined): string[] {
  if (node?.valueKind !== 'object') {
    return [];
  }
  return node.children
    .map((entry) => entry.key)
    .filter((key): key is string => Boolean(key));
}

/** Parameter names and types; defaults are never read. */
function parametersOf(node: DataNode | undefined): CircleCiParameter[] {
  if (node?.valueKind !== 'object') {
    return [];
  }
  return node.children
    .filter((entry) => entry.key)
    .map((entry) => ({
      name: entry.key as string,
      type: spokenSafe(scalarOf(child(entry, 'type'))),
    }));
}

interface ExecutorShape {
  dockerImages: string[];
  machineImage?: string;
  machine: boolean;
  macosXcode?: string;
  resourceClass?: string;
  environmentNames: string[];
}

/** docker / machine / macos / resource_class of a job or executor. */
function executorShapeOf(node: DataNode | undefined): ExecutorShape {
  const shape: ExecutorShape = {
    dockerImages: [],
    machine: false,
    environmentNames: [],
  };
  if (!node) {
    return shape;
  }
  const docker = child(node, 'docker');
  if (docker?.valueKind === 'array') {
    for (const entry of docker.children) {
      const image = spokenSafe(scalarOf(child(entry, 'image')));
      if (image) {
        shape.dockerImages.push(image);
      }
      shape.environmentNames.push(
        ...environmentNamesOf(child(entry, 'environment')),
      );
    }
  }
  const machine = child(node, 'machine');
  if (machine) {
    shape.machine = true;
    shape.machineImage = spokenSafe(scalarOf(child(machine, 'image')));
  }
  const macos = child(node, 'macos');
  if (macos) {
    shape.macosXcode = spokenSafe(scalarOf(child(macos, 'xcode'))) ?? '';
  }
  shape.resourceClass = spokenSafe(scalarOf(child(node, 'resource_class')));
  return shape;
}

/** The executor a job names: a string, or {name: …} with overrides. */
function executorNameOf(jobNode: DataNode): string | undefined {
  const executor = child(jobNode, 'executor');
  if (!executor) {
    return undefined;
  }
  if (executor.valueKind === 'object') {
    return spokenSafe(scalarOf(child(executor, 'name')));
  }
  return spokenSafe(scalarOf(executor));
}

function stepsOf(node: DataNode | undefined): DataNode[] {
  const steps = child(node, 'steps');
  return steps?.valueKind === 'array' ? steps.children : [];
}

interface RawDoc {
  root: DataNode;
  info: CircleCiInfo;
  jobNodes: Map<string, DataNode>;
  commandNodes: Map<string, DataNode>;
}

function parseOrbs(root: DataNode): CircleCiOrb[] {
  const orbs = child(root, 'orbs');
  if (orbs?.valueKind !== 'object') {
    return [];
  }
  return orbs.children
    .filter((entry) => entry.key)
    .map((entry) => {
      const ref = spokenSafe(scalarOf(entry));
      return {
        alias: entry.key as string,
        ref,
        inline: entry.valueKind === 'object',
      };
    });
}

function parseExecutors(root: DataNode): CircleCiExecutor[] {
  const executors = child(root, 'executors');
  if (executors?.valueKind !== 'object') {
    return [];
  }
  return executors.children
    .filter((entry) => entry.key)
    .map((entry) => {
      const shape = executorShapeOf(entry);
      return {
        name: entry.key as string,
        dockerImages: shape.dockerImages,
        machineImage: shape.machineImage,
        machine: shape.machine,
        macosXcode: shape.macosXcode,
        resourceClass: shape.resourceClass,
      };
    });
}

function parseCommands(
  root: DataNode,
): { commands: CircleCiCommand[]; nodes: Map<string, DataNode> } {
  const commandsNode = child(root, 'commands');
  const commands: CircleCiCommand[] = [];
  const nodes = new Map<string, DataNode>();
  if (commandsNode?.valueKind !== 'object') {
    return { commands, nodes };
  }
  for (const entry of commandsNode.children) {
    if (!entry.key) {
      continue;
    }
    nodes.set(entry.key, entry);
    commands.push({
      name: entry.key,
      parameters: parametersOf(child(entry, 'parameters')),
      stepCount: stepsOf(entry).length,
    });
  }
  return { commands, nodes };
}

function filterList(
  filters: DataNode | undefined,
  group: string,
  key: string,
): string[] {
  return spokenList(stringList(child(child(filters, group), key)));
}

function parseWorkflowJob(entry: DataNode): CircleCiWorkflowJob | undefined {
  const scalar = scalarOf(entry);
  if (scalar) {
    return {
      name: spokenSafe(scalar) ?? scalar,
      requires: [],
      approval: false,
      contexts: [],
      branchOnly: [],
      branchIgnore: [],
      tagOnly: [],
      tagIgnore: [],
      matrixParameters: [],
    };
  }
  if (entry.valueKind !== 'object' || entry.children.length === 0) {
    return undefined;
  }
  // A workflow job entry is a one-key mapping: the job name
  // (or orb job) mapped to its requires/filters/context.
  const [jobEntry] = entry.children;
  if (!jobEntry.key) {
    return undefined;
  }
  const filters = child(jobEntry, 'filters');
  const matrix = child(jobEntry, 'matrix');
  const matrixParams = child(matrix, 'parameters');
  return {
    name: jobEntry.key,
    displayName: spokenSafe(scalarOf(child(jobEntry, 'name'))),
    requires: spokenList(stringList(child(jobEntry, 'requires'))),
    approval: scalarOf(child(jobEntry, 'type')) === 'approval',
    contexts: spokenList(stringList(child(jobEntry, 'context'))),
    branchOnly: filterList(filters, 'branches', 'only'),
    branchIgnore: filterList(filters, 'branches', 'ignore'),
    tagOnly: filterList(filters, 'tags', 'only'),
    tagIgnore: filterList(filters, 'tags', 'ignore'),
    matrixParameters:
      matrixParams?.valueKind === 'object'
        ? matrixParams.children
            .map((param) => param.key)
            .filter((key): key is string => Boolean(key))
        : [],
  };
}

function parseWorkflows(root: DataNode): CircleCiWorkflow[] {
  const workflowsNode = child(root, 'workflows');
  if (workflowsNode?.valueKind !== 'object') {
    return [];
  }
  const workflows: CircleCiWorkflow[] = [];
  for (const entry of workflowsNode.children) {
    if (!entry.key || entry.key === 'version') {
      // The old workflows: {version: 2, …} shape.
      continue;
    }
    if (entry.valueKind !== 'object') {
      continue;
    }
    const jobsNode = child(entry, 'jobs');
    const jobs =
      jobsNode?.valueKind === 'array'
        ? jobsNode.children
            .map((job) => parseWorkflowJob(job))
            .filter((job): job is CircleCiWorkflowJob => Boolean(job))
        : [];
    const triggersNode = child(entry, 'triggers');
    const triggers: CircleCiTrigger[] = [];
    if (triggersNode?.valueKind === 'array') {
      for (const trigger of triggersNode.children) {
        const schedule = child(trigger, 'schedule');
        if (schedule) {
          const filters = child(schedule, 'filters');
          triggers.push({
            kind: 'schedule',
            cron: spokenSafe(scalarOf(child(schedule, 'cron'))),
            branchOnly: filterList(filters, 'branches', 'only'),
            branchIgnore: filterList(filters, 'branches', 'ignore'),
          });
        } else if (trigger.children[0]?.key) {
          triggers.push({
            kind: trigger.children[0].key,
            branchOnly: [],
            branchIgnore: [],
          });
        }
      }
    }
    workflows.push({
      name: entry.key,
      jobs,
      triggers,
      conditional: Boolean(child(entry, 'when') ?? child(entry, 'unless')),
    });
  }
  return workflows;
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
  const problems: string[] = [];
  const executors = parseExecutors(root);
  const { commands, nodes: commandNodes } = parseCommands(root);

  const jobs: CircleCiJobSummary[] = [];
  const jobNodes = new Map<string, DataNode>();
  const jobsNode = child(root, 'jobs');
  if (jobsNode && jobsNode.valueKind !== 'object') {
    problems.push('jobs');
  }
  if (jobsNode?.valueKind === 'object') {
    for (const entry of jobsNode.children) {
      if (!entry.key) {
        continue;
      }
      if (entry.valueKind !== 'object') {
        problems.push(entry.key);
        continue;
      }
      jobNodes.set(entry.key, entry);
      const shape = executorShapeOf(entry);
      const executorName = executorNameOf(entry);
      // A job on a named executor inherits its image and
      // resource class unless it overrides them itself.
      const named = executorName
        ? executors.find((executor) => executor.name === executorName)
        : undefined;
      const environmentNames = [
        ...new Set([
          ...environmentNamesOf(child(entry, 'environment')),
          ...shape.environmentNames,
        ]),
      ];
      jobs.push({
        name: entry.key,
        executorName,
        dockerImages:
          shape.dockerImages.length > 0
            ? shape.dockerImages
            : (named?.dockerImages ?? []),
        machineImage: shape.machineImage ?? named?.machineImage,
        machine: shape.machine || Boolean(named?.machine),
        macosXcode: shape.macosXcode ?? named?.macosXcode,
        resourceClass: shape.resourceClass ?? named?.resourceClass,
        parallelism: spokenSafe(scalarOf(child(entry, 'parallelism'))),
        workingDirectory: spokenSafe(
          scalarOf(child(entry, 'working_directory')),
        ),
        environmentNames,
        parameters: parametersOf(child(entry, 'parameters')),
        stepCount: stepsOf(entry).length,
      });
    }
  }

  const info: CircleCiInfo = {
    version: spokenSafe(scalarOf(child(root, 'version'))),
    setup: scalarOf(child(root, 'setup')) === 'true',
    orbs: parseOrbs(root),
    executors,
    commands,
    pipelineParameters: parametersOf(child(root, 'parameters')),
    jobs,
    workflows: parseWorkflows(root),
    problems,
  };
  return { root, info, jobNodes, commandNodes };
}

/** Parse a CircleCI config document. */
export function parseCircleCi(text: string): CircleCiParse {
  const raw = parseRawDoc(text);
  if ('error' in raw) {
    return { ok: false, error: raw.error, line: raw.line };
  }
  return { ok: true, info: raw.info };
}

function readOnlyTail(language: CircleCiLanguage): string {
  return language === 'hi'
    ? 'मैंने कोई pipeline नहीं चलाया; यह सिर्फ़ पढ़ना है, offline।'
    : 'I did not trigger a pipeline; this is read-only and offline.';
}

function malformedSpoken(
  fileName: string,
  error: string,
  line: number | undefined,
  language: CircleCiLanguage,
): string {
  const lineText =
    line !== undefined
      ? language === 'hi'
        ? ` line ${line + 1} पर`
        : ` at line ${line + 1}`
      : '';
  return language === 'hi'
    ? `${fileName} पढ़ा नहीं जा सकता: YAML सही नहीं है${lineText}: ${error}। पहले इसे ठीक कीजिए, फिर मैं CircleCI config समझाऊँगा। मैंने कोई pipeline नहीं चलाया।`
    : `${fileName} is unreadable: the YAML is not valid${lineText}: ${error}. Fix that first and I will explain the CircleCI config. I did not trigger a pipeline.`;
}

/** "circleci/node@7.1.0" spoken as name plus version. */
function orbSpoken(orb: CircleCiOrb, language: CircleCiLanguage): string {
  const hi = language === 'hi';
  if (orb.inline || !orb.ref) {
    return hi
      ? `${orb.alias} (इसी file में बना inline orb)`
      : `${orb.alias} (an inline orb defined in this file)`;
  }
  const at = orb.ref.lastIndexOf('@');
  if (at > 0) {
    const name = orb.ref.slice(0, at);
    const version = orb.ref.slice(at + 1);
    return hi
      ? `${orb.alias} यानी ${name} version ${version}`
      : `${orb.alias} is ${name} version ${version}`;
  }
  return `${orb.alias} is ${orb.ref}`;
}

function executorSpoken(
  executor: CircleCiExecutor,
  language: CircleCiLanguage,
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (executor.dockerImages.length > 0) {
    parts.push(
      hi
        ? `docker image ${cappedList(executor.dockerImages, 4, language)}`
        : `docker image${executor.dockerImages.length === 1 ? '' : 's'} ${cappedList(executor.dockerImages, 4, language)}`,
    );
  }
  if (executor.machine) {
    parts.push(
      executor.machineImage
        ? hi
          ? `machine image ${executor.machineImage}`
          : `machine image ${executor.machineImage}`
        : hi
          ? 'machine executor'
          : 'a machine executor',
    );
  }
  if (executor.macosXcode !== undefined) {
    parts.push(
      executor.macosXcode
        ? `macOS Xcode ${executor.macosXcode}`
        : hi
          ? 'macOS executor'
          : 'a macOS executor',
    );
  }
  if (executor.resourceClass) {
    parts.push(`resource class ${executor.resourceClass}`);
  }
  return parts.length > 0
    ? `${executor.name} (${parts.join(', ')})`
    : executor.name;
}

function parametersSpoken(
  parameters: CircleCiParameter[],
  language: CircleCiLanguage,
): string {
  return cappedList(
    parameters.map((param) =>
      param.type ? `${param.name} (${param.type})` : param.name,
    ),
    CIRCLECI_NAME_CAP,
    language,
  );
}

function triggerSpoken(
  trigger: CircleCiTrigger,
  language: CircleCiLanguage,
): string {
  const hi = language === 'hi';
  const parts: string[] = [
    trigger.kind === 'schedule'
      ? hi
        ? 'schedule trigger'
        : 'a schedule trigger'
      : `${trigger.kind} trigger`,
  ];
  if (trigger.cron) {
    parts.push(`cron ${trigger.cron}`);
  }
  if (trigger.branchOnly.length > 0) {
    parts.push(
      hi
        ? `सिर्फ़ ${cappedList(trigger.branchOnly, 6, language)} branch पर`
        : `only on ${cappedList(trigger.branchOnly, 6, language)}`,
    );
  }
  if (trigger.branchIgnore.length > 0) {
    parts.push(
      hi
        ? `${cappedList(trigger.branchIgnore, 6, language)} को छोड़कर`
        : `except ${cappedList(trigger.branchIgnore, 6, language)}`,
    );
  }
  return parts.join(', ');
}

/** "Explain this circleci config" — version, orbs, executors, jobs, workflows. */
export function formatCircleCiExplain(
  text: string,
  language: CircleCiLanguage = 'en',
  fileName = 'config.yml',
): string {
  const hi = language === 'hi';
  const raw = parseRawDoc(text);
  if ('error' in raw) {
    return malformedSpoken(fileName, raw.error, raw.line, language);
  }
  const info = raw.info;
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `यह ${fileName} है, एक CircleCI config${info.version ? `, version ${info.version}` : ', जिसमें कोई version नहीं लिखा है'}${info.setup ? '। यह setup यानी dynamic config है, इसलिए असली config बाद में बनती है' : ''}।`
      : `This is ${fileName}, a CircleCI config${info.version ? `, version ${info.version}` : ' with no version written'}${info.setup ? '. It is a setup, or dynamic, config, so the real config is generated later' : ''}.`,
  );
  sentences.push(
    info.orbs.length > 0
      ? hi
        ? `Orbs: ${cappedList(info.orbs.map((orb) => orbSpoken(orb, language)), CIRCLECI_NAME_CAP, language)}। Orbs सिर्फ़ नाम से बताए गए हैं, offline होने से fetch नहीं किए।`
        : `Orbs: ${cappedList(info.orbs.map((orb) => orbSpoken(orb, language)), CIRCLECI_NAME_CAP, language)}. Orbs are named only, not fetched, because this is offline.`
      : hi
        ? 'कोई orbs नहीं हैं।'
        : 'There are no orbs.',
  );
  sentences.push(
    info.executors.length > 0
      ? hi
        ? `Executors: ${cappedList(info.executors.map((executor) => executorSpoken(executor, language)), CIRCLECI_NAME_CAP, language)}।`
        : `Executors: ${cappedList(info.executors.map((executor) => executorSpoken(executor, language)), CIRCLECI_NAME_CAP, language)}.`
      : hi
        ? 'कोई अपने executors नहीं बने हैं; हर job अपना executor लिखता है।'
        : 'No reusable executors are defined; each job writes its own.',
  );
  sentences.push(
    hi
      ? `कुल ${info.jobs.length} jobs हैं${info.jobs.length > 0 ? `: ${cappedList(info.jobs.map((job) => job.name), CIRCLECI_JOB_CAP, language)}` : ''}।`
      : `There ${info.jobs.length === 1 ? 'is' : 'are'} ${info.jobs.length} ${info.jobs.length === 1 ? 'job' : 'jobs'} in total${info.jobs.length > 0 ? `: ${cappedList(info.jobs.map((job) => job.name), CIRCLECI_JOB_CAP, language)}` : ''}.`,
  );
  if (info.workflows.length > 0) {
    const described = info.workflows.map((workflow) => {
      const parts: string[] = [
        hi
          ? `${workflow.jobs.length} jobs`
          : `${workflow.jobs.length} ${workflow.jobs.length === 1 ? 'job' : 'jobs'}`,
      ];
      const approvals = workflow.jobs.filter((job) => job.approval);
      if (approvals.length > 0) {
        parts.push(
          hi
            ? `approval: ${cappedList(approvals.map((job) => job.displayName ?? job.name), 4, language)}`
            : `approval ${cappedList(approvals.map((job) => job.displayName ?? job.name), 4, language)}`,
        );
      }
      if (workflow.conditional) {
        parts.push(hi ? 'शर्त के साथ चलता है' : 'runs conditionally');
      }
      for (const trigger of workflow.triggers) {
        parts.push(triggerSpoken(trigger, language));
      }
      return `${workflow.name} (${parts.join(', ')})`;
    });
    sentences.push(
      hi
        ? `Workflows: ${cappedList(described, CIRCLECI_NAME_CAP, language)}।`
        : `Workflows: ${cappedList(described, CIRCLECI_NAME_CAP, language)}.`,
    );
    const anyTrigger = info.workflows.some(
      (workflow) => workflow.triggers.length > 0,
    );
    if (!anyTrigger) {
      sentences.push(
        hi
          ? 'इस file में कोई schedule trigger नहीं लिखा है।'
          : 'No schedule triggers are written in this file.',
      );
    }
    const defined = new Set(info.jobs.map((job) => job.name));
    const external = [
      ...new Set(
        info.workflows.flatMap((workflow) =>
          workflow.jobs
            .filter((job) => !job.approval && !defined.has(job.name))
            .map((job) => job.name),
        ),
      ),
    ];
    if (external.length > 0) {
      sentences.push(
        hi
          ? `Workflows में ${cappedList(external, CIRCLECI_NAME_CAP, language)} भी हैं, जो इस file में बने jobs नहीं हैं, इसलिए वे orb jobs लगते हैं।`
          : `The workflows also reference ${cappedList(external, CIRCLECI_NAME_CAP, language)}, which ${external.length === 1 ? 'is not a job' : 'are not jobs'} defined in this file, so ${external.length === 1 ? 'it looks' : 'they look'} like orb jobs.`,
      );
    }
  } else {
    sentences.push(
      hi
        ? 'कोई workflows नहीं लिखे हैं।'
        : 'No workflows are written.',
    );
  }
  sentences.push(
    info.commands.length > 0
      ? hi
        ? `Reusable commands: ${cappedList(info.commands.map((command) => command.parameters.length > 0 ? `${command.name} (parameters: ${parametersSpoken(command.parameters, language)})` : command.name), CIRCLECI_NAME_CAP, language)}।`
        : `Reusable commands: ${cappedList(info.commands.map((command) => command.parameters.length > 0 ? `${command.name} (parameters: ${parametersSpoken(command.parameters, language)})` : command.name), CIRCLECI_NAME_CAP, language)}.`
      : hi
        ? 'कोई reusable commands नहीं हैं।'
        : 'There are no reusable commands.',
  );
  sentences.push(
    info.pipelineParameters.length > 0
      ? hi
        ? `Pipeline parameters: ${parametersSpoken(info.pipelineParameters, language)}। मैं parameter defaults नहीं पढ़ता।`
        : `Pipeline parameters: ${parametersSpoken(info.pipelineParameters, language)}. I do not read parameter defaults.`
      : hi
        ? 'कोई pipeline parameters नहीं हैं।'
        : 'There are no pipeline parameters.',
  );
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

/** Workflow memberships of one job: workflow, requires, filters. */
function membershipsOf(
  info: CircleCiInfo,
  jobName: string,
): { workflow: string; entry: CircleCiWorkflowJob }[] {
  const found: { workflow: string; entry: CircleCiWorkflowJob }[] = [];
  for (const workflow of info.workflows) {
    for (const entry of workflow.jobs) {
      if (entry.name === jobName || entry.displayName === jobName) {
        found.push({ workflow: workflow.name, entry });
      }
    }
  }
  return found;
}

function membershipSpoken(
  membership: { workflow: string; entry: CircleCiWorkflowJob },
  language: CircleCiLanguage,
): string {
  const hi = language === 'hi';
  const { entry } = membership;
  const parts: string[] = [
    hi ? `workflow ${membership.workflow} में` : `in workflow ${membership.workflow}`,
  ];
  if (entry.requires.length > 0) {
    parts.push(
      hi
        ? `पहले चाहिए (requires): ${cappedList(entry.requires, CIRCLECI_NAME_CAP, language)}`
        : `requires ${cappedList(entry.requires, CIRCLECI_NAME_CAP, language)}`,
    );
  }
  if (entry.contexts.length > 0) {
    parts.push(
      hi
        ? `contexts: ${cappedList(entry.contexts, 6, language)}`
        : `contexts ${cappedList(entry.contexts, 6, language)}`,
    );
  }
  if (entry.branchOnly.length > 0) {
    parts.push(
      hi
        ? `सिर्फ़ ${cappedList(entry.branchOnly, 6, language)} branch पर`
        : `only on branch ${cappedList(entry.branchOnly, 6, language)}`,
    );
  }
  if (entry.branchIgnore.length > 0) {
    parts.push(
      hi
        ? `${cappedList(entry.branchIgnore, 6, language)} branch को छोड़कर`
        : `ignoring branch ${cappedList(entry.branchIgnore, 6, language)}`,
    );
  }
  if (entry.tagOnly.length > 0) {
    parts.push(
      hi
        ? `सिर्फ़ ${cappedList(entry.tagOnly, 6, language)} tag पर`
        : `only on tag ${cappedList(entry.tagOnly, 6, language)}`,
    );
  }
  if (entry.matrixParameters.length > 0) {
    parts.push(
      hi
        ? `matrix parameters: ${cappedList(entry.matrixParameters, 6, language)}`
        : `matrix parameters ${cappedList(entry.matrixParameters, 6, language)}`,
    );
  }
  return parts.join(', ');
}

function jobShapeSpoken(
  job: CircleCiJobSummary,
  language: CircleCiLanguage,
): string[] {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (job.executorName) {
    parts.push(
      hi ? `executor ${job.executorName} पर` : `on executor ${job.executorName}`,
    );
  }
  if (job.dockerImages.length > 0) {
    parts.push(
      hi
        ? `docker image ${cappedList(job.dockerImages, 4, language)}`
        : `docker image${job.dockerImages.length === 1 ? '' : 's'} ${cappedList(job.dockerImages, 4, language)}`,
    );
  }
  if (job.machine) {
    parts.push(
      job.machineImage
        ? `machine image ${job.machineImage}`
        : hi
          ? 'machine executor'
          : 'a machine executor',
    );
  }
  if (job.macosXcode !== undefined) {
    parts.push(
      job.macosXcode
        ? `macOS Xcode ${job.macosXcode}`
        : hi
          ? 'macOS executor'
          : 'a macOS executor',
    );
  }
  if (job.resourceClass) {
    parts.push(`resource class ${job.resourceClass}`);
  }
  if (job.parallelism && job.parallelism !== '1') {
    parts.push(
      hi ? `parallelism ${job.parallelism}` : `parallelism ${job.parallelism}`,
    );
  }
  return parts;
}

/** "List circleci jobs" — name, images, resource class, workflows. */
export function formatCircleCiJobs(
  text: string,
  language: CircleCiLanguage = 'en',
  fileName = 'config.yml',
): string {
  const hi = language === 'hi';
  const raw = parseRawDoc(text);
  if ('error' in raw) {
    return malformedSpoken(fileName, raw.error, raw.line, language);
  }
  const info = raw.info;
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `इस CircleCI config में ${info.jobs.length} jobs हैं।`
      : `This CircleCI config has ${info.jobs.length} ${info.jobs.length === 1 ? 'job' : 'jobs'}.`,
  );
  const describe = (job: CircleCiJobSummary): string => {
    const parts: string[] = [
      hi ? `job ${job.name}` : `Job ${job.name}`,
      ...jobShapeSpoken(job, language),
    ];
    const memberships = membershipsOf(info, job.name);
    if (memberships.length > 0) {
      parts.push(
        ...memberships.map((membership) =>
          membershipSpoken(membership, language),
        ),
      );
    } else if (info.workflows.length > 0) {
      parts.push(
        hi
          ? 'किसी workflow में नहीं दिखा'
          : 'not in any workflow I can see',
      );
    }
    return `${parts.join(', ')}.`;
  };
  sentences.push(...info.jobs.slice(0, CIRCLECI_JOB_CAP).map(describe));
  if (info.jobs.length > CIRCLECI_JOB_CAP) {
    sentences.push(
      hi
        ? `और बाकी ${info.jobs.length - CIRCLECI_JOB_CAP} jobs हैं।`
        : `And ${info.jobs.length - CIRCLECI_JOB_CAP} more jobs.`,
    );
  }
  const approvals = info.workflows.flatMap((workflow) =>
    workflow.jobs
      .filter((job) => job.approval)
      .map((job) => `${job.displayName ?? job.name} (${workflow.name})`),
  );
  if (approvals.length > 0) {
    sentences.push(
      hi
        ? `Approval steps, जहाँ कोई इंसान आगे बढ़ने की मंज़ूरी देता है: ${cappedList(approvals, CIRCLECI_NAME_CAP, language)}।`
        : `Approval steps, where a person approves before it continues: ${cappedList(approvals, CIRCLECI_NAME_CAP, language)}.`,
    );
  }
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

/** Find a job by spoken name: exact, then separator-insensitive. */
function findJob(info: CircleCiInfo, wanted: string): CircleCiJobSummary[] {
  const exact = info.jobs.filter((job) => job.name === wanted);
  if (exact.length > 0) {
    return exact;
  }
  const fold = (value: string): string =>
    value.toLowerCase().replace(/[\s_-]+/g, '');
  const folded = fold(wanted);
  const byFold = info.jobs.filter((job) => fold(job.name) === folded);
  if (byFold.length > 0) {
    return byFold;
  }
  const lower = wanted.toLowerCase();
  return info.jobs.filter((job) => job.name.toLowerCase() === lower);
}

/**
 * A cache key named as written, never expanded: a checksum
 * template is described as a checksum of its file, a branch
 * or revision template by what it stands for, and any other
 * template by its expression — the value it would produce
 * is never guessed.
 */
function cacheKeySpoken(
  key: string,
  language: CircleCiLanguage,
): string {
  const hi = language === 'hi';
  const described = key
    .replace(
      /\{\{\s*checksum\s+["']([^"']+)["']\s*\}\}/g,
      hi ? '(checksum: $1)' : '(checksum of $1)',
    )
    .replace(/\{\{\s*\.Branch\s*\}\}/g, hi ? '(branch का नाम)' : '(branch name)')
    .replace(
      /\{\{\s*\.Revision\s*\}\}/g,
      hi ? '(commit revision)' : '(commit revision)',
    )
    .replace(/\{\{\s*([^}]{1,60}?)\s*\}\}/g, '($1)');
  return spokenSafe(described) ?? key;
}

function commandSummary(
  command: string | undefined,
  language: CircleCiLanguage,
): string {
  const hi = language === 'hi';
  const programs = (command ?? '')
    .split('\n')
    .map((line) => firstProgram(line))
    .filter((program): program is string => Boolean(program));
  if (programs.length === 0) {
    return hi ? 'कोई command नहीं दिखा' : 'no command I can see';
  }
  return hi
    ? `${programs.length} commands, शुरुआत इनसे: ${cappedList(programs, CIRCLECI_PROGRAM_CAP, language)}`
    : `${programs.length} ${programs.length === 1 ? 'command' : 'commands'}, starting with ${cappedList(programs, CIRCLECI_PROGRAM_CAP, language)}`;
}

/** One step, summarized. Full commands and values never spoken. */
function stepSpoken(
  step: DataNode,
  raw: RawDoc,
  language: CircleCiLanguage,
): string {
  const hi = language === 'hi';
  const scalar = scalarOf(step);
  if (scalar) {
    if (scalar === 'checkout') {
      return hi ? 'checkout, यानी code लेना' : 'checkout, fetching the code';
    }
    if (scalar.includes('/')) {
      return hi ? `orb step ${scalar}` : `orb step ${scalar}`;
    }
    const command = raw.info.commands.find((entry) => entry.name === scalar);
    if (command) {
      return hi
        ? `reusable command ${scalar}, जिसके ${command.stepCount} steps हैं`
        : `reusable command ${scalar}, which has ${command.stepCount} ${command.stepCount === 1 ? 'step' : 'steps'}`;
    }
    return hi ? `step ${spokenSafe(scalar) ?? scalar}` : `step ${spokenSafe(scalar) ?? scalar}`;
  }
  if (step.valueKind !== 'object' || step.children.length === 0) {
    return hi ? 'एक step जो मैं नहीं पढ़ सका' : 'a step I could not read';
  }
  const [entry] = step.children;
  const kind = entry.key ?? '';
  const value = entry;
  switch (kind) {
    case 'checkout': {
      const path = spokenSafe(scalarOf(child(value, 'path')));
      return hi
        ? `checkout, यानी code लेना${path ? `, ${path} में` : ''}`
        : `checkout, fetching the code${path ? ` into ${path}` : ''}`;
    }
    case 'run':
    case 'deploy': {
      const name =
        value.valueKind === 'object'
          ? spokenSafe(scalarOf(child(value, 'name')))
          : undefined;
      const command =
        value.valueKind === 'object'
          ? scalarOf(child(value, 'command'))
          : scalarOf(value);
      const extras: string[] = [];
      if (value.valueKind === 'object') {
        if (scalarOf(child(value, 'background')) === 'true') {
          extras.push(hi ? 'background में' : 'in the background');
        }
        const when = spokenSafe(scalarOf(child(value, 'when')));
        if (when && when !== 'on_success') {
          extras.push(`when ${when}`);
        }
        const envNames = environmentNamesOf(child(value, 'environment'));
        if (envNames.length > 0) {
          extras.push(
            hi
              ? `environment नाम: ${cappedList(envNames, 6, language)}`
              : `environment names ${cappedList(envNames, 6, language)}`,
          );
        }
      }
      return hi
        ? `run${name ? `, नाम "${name}"` : ''}: ${commandSummary(command, language)}${extras.length > 0 ? ` (${extras.join(', ')})` : ''}`
        : `run${name ? ` named "${name}"` : ''}: ${commandSummary(command, language)}${extras.length > 0 ? ` (${extras.join(', ')})` : ''}`;
    }
    case 'setup_remote_docker': {
      const version =
        value.valueKind === 'object'
          ? spokenSafe(scalarOf(child(value, 'version')))
          : undefined;
      const caching =
        value.valueKind === 'object'
          ? scalarOf(child(value, 'docker_layer_caching'))
          : undefined;
      return hi
        ? `setup_remote_docker, यानी दूर का Docker तैयार करना${version ? `, version ${version}` : ''}${caching ? `, docker layer caching ${caching === 'true' ? 'चालू' : 'बंद'}` : ''}`
        : `setup_remote_docker, preparing a remote Docker${version ? `, version ${version}` : ''}${caching ? `, docker layer caching ${caching === 'true' ? 'on' : 'off'}` : ''}`;
    }
    case 'restore_cache': {
      const keys =
        value.valueKind === 'object'
          ? [
              ...stringList(child(value, 'keys')),
              ...stringList(child(value, 'key')),
            ]
          : [];
      const name =
        value.valueKind === 'object'
          ? spokenSafe(scalarOf(child(value, 'name')))
          : undefined;
      return hi
        ? `restore_cache${name ? `, नाम "${name}"` : ''}, keys: ${keys.length > 0 ? cappedList(keys.map((key) => cacheKeySpoken(key, language)), 4, language) : 'कोई key नहीं दिखी'}; keys जैसी लिखी हैं वैसी बताई हैं, expand नहीं कीं`
        : `restore_cache${name ? ` named "${name}"` : ''}, keys: ${keys.length > 0 ? cappedList(keys.map((key) => cacheKeySpoken(key, language)), 4, language) : 'no key I can see'}; keys are named as written, not expanded`;
    }
    case 'save_cache': {
      const key =
        value.valueKind === 'object'
          ? scalarOf(child(value, 'key'))
          : undefined;
      const paths =
        value.valueKind === 'object'
          ? spokenList(stringList(child(value, 'paths')))
          : [];
      return hi
        ? `save_cache, key: ${key ? cacheKeySpoken(key, language) : 'कोई key नहीं दिखी'}${paths.length > 0 ? `, paths: ${cappedList(paths, 6, language)}` : ''}; key जैसी लिखी है वैसी बताई है, expand नहीं की`
        : `save_cache, key: ${key ? cacheKeySpoken(key, language) : 'no key I can see'}${paths.length > 0 ? `, paths: ${cappedList(paths, 6, language)}` : ''}; the key is named as written, not expanded`;
    }
    case 'store_artifacts': {
      const path =
        value.valueKind === 'object'
          ? spokenSafe(scalarOf(child(value, 'path')))
          : spokenSafe(scalarOf(value));
      const destination =
        value.valueKind === 'object'
          ? spokenSafe(scalarOf(child(value, 'destination')))
          : undefined;
      return hi
        ? `store_artifacts${path ? `, path ${path}` : ''}${destination ? `, destination ${destination}` : ''}`
        : `store_artifacts${path ? `, path ${path}` : ''}${destination ? `, destination ${destination}` : ''}`;
    }
    case 'store_test_results': {
      const path =
        value.valueKind === 'object'
          ? spokenSafe(scalarOf(child(value, 'path')))
          : spokenSafe(scalarOf(value));
      return hi
        ? `store_test_results${path ? `, path ${path}` : ''}`
        : `store_test_results${path ? `, path ${path}` : ''}`;
    }
    case 'persist_to_workspace': {
      const root =
        value.valueKind === 'object'
          ? spokenSafe(scalarOf(child(value, 'root')))
          : undefined;
      const paths =
        value.valueKind === 'object'
          ? spokenList(stringList(child(value, 'paths')))
          : [];
      return hi
        ? `persist_to_workspace${root ? `, root ${root}` : ''}${paths.length > 0 ? `, paths: ${cappedList(paths, 6, language)}` : ''}`
        : `persist_to_workspace${root ? `, root ${root}` : ''}${paths.length > 0 ? `, paths: ${cappedList(paths, 6, language)}` : ''}`;
    }
    case 'attach_workspace': {
      const at =
        value.valueKind === 'object'
          ? spokenSafe(scalarOf(child(value, 'at')))
          : undefined;
      return hi
        ? `attach_workspace${at ? `, ${at} पर` : ''}`
        : `attach_workspace${at ? ` at ${at}` : ''}`;
    }
    case 'add_ssh_keys': {
      const fingerprints =
        value.valueKind === 'object'
          ? stringList(child(value, 'fingerprints'))
          : [];
      return hi
        ? `add_ssh_keys${fingerprints.length > 0 ? `, ${fingerprints.length} fingerprints के साथ, जो मैं कभी नहीं पढ़ता` : ''}`
        : `add_ssh_keys${fingerprints.length > 0 ? ` with ${fingerprints.length} ${fingerprints.length === 1 ? 'fingerprint' : 'fingerprints'}, which I never read aloud` : ''}`;
    }
    case 'when':
    case 'unless': {
      const nested = stepsOf(value);
      const summaries = nested
        .slice(0, 4)
        .map((inner) => stepSpoken(inner, raw, language));
      return hi
        ? `${kind} शर्त के साथ ${nested.length} steps${summaries.length > 0 ? `: ${summaries.join('; ')}` : ''}; शर्त मैं शब्दशः नहीं पढ़ता`
        : `${nested.length} ${nested.length === 1 ? 'step' : 'steps'} under a ${kind} condition${summaries.length > 0 ? `: ${summaries.join('; ')}` : ''}; I do not read the condition verbatim`;
    }
    default: {
      const passedNames =
        value.valueKind === 'object'
          ? value.children
              .map((param) => param.key)
              .filter((key): key is string => Boolean(key))
          : [];
      const command = raw.info.commands.find((entry2) => entry2.name === kind);
      if (command) {
        return hi
          ? `reusable command ${kind}${passedNames.length > 0 ? `, parameters: ${cappedList(passedNames, 6, language)}` : ''}, जिसके ${command.stepCount} steps हैं`
          : `reusable command ${kind}${passedNames.length > 0 ? ` with parameters ${cappedList(passedNames, 6, language)}` : ''}, which has ${command.stepCount} ${command.stepCount === 1 ? 'step' : 'steps'}`;
      }
      if (kind.includes('/')) {
        return hi
          ? `orb step ${kind}${passedNames.length > 0 ? `, parameters: ${cappedList(passedNames, 6, language)}` : ''}`
          : `orb step ${kind}${passedNames.length > 0 ? ` with parameters ${cappedList(passedNames, 6, language)}` : ''}`;
      }
      return hi
        ? `step ${kind}${passedNames.length > 0 ? `, parameters: ${cappedList(passedNames, 6, language)}` : ''}`
        : `step ${kind}${passedNames.length > 0 ? ` with parameters ${cappedList(passedNames, 6, language)}` : ''}`;
    }
  }
}

/** "What does the build job do in circleci" — one job in detail. */
export function formatCircleCiJob(
  text: string,
  wanted: string,
  language: CircleCiLanguage = 'en',
  fileName = 'config.yml',
): string {
  const hi = language === 'hi';
  const raw = parseRawDoc(text);
  if ('error' in raw) {
    return malformedSpoken(fileName, raw.error, raw.line, language);
  }
  const info = raw.info;
  const name = wanted.trim();
  if (!name) {
    return hi
      ? `किस job के बारे में बताऊँ? Jobs हैं: ${cappedList(info.jobs.map((job) => job.name), CIRCLECI_NAME_CAP, language)}।`
      : `Which job should I explain? The jobs are: ${cappedList(info.jobs.map((job) => job.name), CIRCLECI_NAME_CAP, language)}.`;
  }
  const matches = findJob(info, name);
  if (matches.length === 0) {
    return hi
      ? `${fileName} में ${name} नाम का कोई job नहीं मिला। Jobs हैं: ${cappedList(info.jobs.map((job) => job.name), CIRCLECI_NAME_CAP, language)}। मैंने कोई pipeline नहीं चलाया।`
      : `I could not find a job called ${name} in ${fileName}. The jobs are: ${cappedList(info.jobs.map((job) => job.name), CIRCLECI_NAME_CAP, language)}. I did not trigger a pipeline.`;
  }
  if (matches.length > 1) {
    return hi
      ? `${name} से कई jobs मिलते हैं: ${cappedList(matches.map((job) => job.name), CIRCLECI_NAME_CAP, language)}। पूरा नाम बताइए।`
      : `${name} matches more than one job: ${cappedList(matches.map((job) => job.name), CIRCLECI_NAME_CAP, language)}. Say the full name.`;
  }
  const job = matches[0];
  const jobNode = raw.jobNodes.get(job.name);
  const sentences: string[] = [];
  const shape = jobShapeSpoken(job, language);
  sentences.push(
    hi
      ? `job ${job.name}${shape.length > 0 ? `, ${shape.join(', ')}` : ''}${job.workingDirectory ? `, working directory ${job.workingDirectory}` : ''}।`
      : `Job ${job.name}${shape.length > 0 ? `, ${shape.join(', ')}` : ''}${job.workingDirectory ? `, working directory ${job.workingDirectory}` : ''}.`,
  );
  if (shape.length === 0) {
    sentences.push(
      hi
        ? 'इसका कोई executor या image नहीं दिखा।'
        : 'No executor or image is set that I can see.',
    );
  }
  const memberships = membershipsOf(info, job.name);
  if (memberships.length > 0) {
    sentences.push(
      hi
        ? `यह ${memberships.map((membership) => membershipSpoken(membership, language)).join('; ')}।`
        : `It is ${memberships.map((membership) => membershipSpoken(membership, language)).join('; ')}.`,
    );
  } else if (info.workflows.length > 0) {
    sentences.push(
      hi
        ? 'यह किसी workflow में नहीं दिखा, इसलिए शायद यह अपने आप नहीं चलेगा।'
        : 'It is not in any workflow I can see, so it may never run by itself.',
    );
  }
  if (job.parameters.length > 0) {
    sentences.push(
      hi
        ? `Job parameters: ${parametersSpoken(job.parameters, language)}। मैं parameter defaults नहीं पढ़ता।`
        : `Job parameters: ${parametersSpoken(job.parameters, language)}. I do not read parameter defaults.`,
    );
  }
  if (job.environmentNames.length > 0) {
    sentences.push(
      hi
        ? `Environment variables set हैं, सिर्फ़ नाम: ${cappedList(job.environmentNames, CIRCLECI_NAME_CAP, language)}। मैं environment values कभी नहीं पढ़ता।`
        : `Environment variables set, names only: ${cappedList(job.environmentNames, CIRCLECI_NAME_CAP, language)}. I never read environment values.`,
    );
  }
  const steps = stepsOf(jobNode);
  if (steps.length > 0) {
    const described = steps
      .slice(0, CIRCLECI_STEP_CAP)
      .map(
        (step, index) =>
          `${index + 1}. ${stepSpoken(step, raw, language)}`,
      );
    sentences.push(
      hi
        ? `इसके ${steps.length} steps हैं: ${described.join('; ')}${steps.length > CIRCLECI_STEP_CAP ? `; और बाकी ${steps.length - CIRCLECI_STEP_CAP} steps` : ''}। पूरी commands मैं कभी नहीं पढ़ता।`
        : `It has ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}: ${described.join('; ')}${steps.length > CIRCLECI_STEP_CAP ? `; and ${steps.length - CIRCLECI_STEP_CAP} more steps` : ''}. I never read full commands aloud.`,
    );
  } else {
    sentences.push(
      hi ? 'कोई steps नहीं दिखे।' : 'No steps are set that I can see.',
    );
  }
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

export function formatCircleCiNoFile(
  openName: string | undefined,
  language: CircleCiLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `${openName} के पास या workspace root तक कोई .circleci/config.yml नहीं मिली, इसलिए CircleCI config नहीं पढ़ सकता। मैंने कोई pipeline नहीं चलाया।`
      : 'कोई .circleci/config.yml नहीं मिली, इसलिए CircleCI config नहीं पढ़ सकता। पहले workspace खोलिए। मैंने कोई pipeline नहीं चलाया।';
  }
  return openName
    ? `I could not find a .circleci/config.yml beside ${openName} or walking up to the workspace root, so I cannot read the CircleCI config. I did not trigger a pipeline.`
    : 'I could not find a .circleci/config.yml, so I cannot read the CircleCI config. Open a workspace first. I did not trigger a pipeline.';
}

export function formatCircleCiTooLarge(
  fileName: string,
  language: CircleCiLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ा है, इसलिए मैं उसे आधा नहीं पढ़ूँगा। मैंने कोई pipeline नहीं चलाया।`
    : `${fileName} is over one megabyte, so I will not half-read it. I did not trigger a pipeline.`;
}
