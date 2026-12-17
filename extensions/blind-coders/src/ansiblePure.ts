/**
 * Ansible playbook reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A playbook is nested YAML whose meaning lives in its
 * indentation — which plays run on which hosts, whether they
 * escalate with become, which tasks and handlers they carry,
 * which roles they apply. This module turns a playbook (or a
 * role tasks file) into spoken answers: explain the playbook,
 * list its tasks, or say which roles it uses.
 *
 * Parsing reuses jsonNavPure's YAML scanner (parseDataDocument),
 * the same focused-YAML approach as the GitLab CI and Actions
 * readers, so flow lists, block scalars and malformed-YAML line
 * numbers behave exactly as JSON/YAML key navigation does. No
 * new dependency. YAML anchors and merge keys are not resolved
 * (same limit as the other readers).
 *
 * Read-only and offline: ansible is never run, nothing is
 * fetched or connected to, and variable values are never
 * spoken — names only, with vault-encrypted variables named as
 * vault. A whole vault-encrypted file ($ANSIBLE_VAULT header)
 * is named as encrypted and never read further. Local
 * include_tasks / import_tasks / import_playbook files are read
 * one level deep by the handler; templated, absolute, missing,
 * oversized or vault includes are named, not followed. Asked in
 * Hindi, answers are spoken in Hindi (Devanagari), play, task
 * and role names staying as written in the file.
 */

import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';

export type AnsibleLanguage = 'en' | 'hi';

/** A local include the handler tried to read, one level deep. */
export interface AnsibleIncludedDoc {
  /** The include path as written in the main file. */
  name: string;
  kind: 'include_tasks' | 'import_tasks' | 'import_playbook';
  text?: string;
  problem?: 'missing' | 'tooLarge' | 'outside' | 'vault' | 'templated';
}

/** What the handler gathered beside the playbook itself. */
export interface AnsibleContext {
  included?: AnsibleIncludedDoc[];
  /** requirements.yml text beside the playbook, when read. */
  requirementsText?: string;
  requirementsName?: string;
  /** requirements.yml exists but is vault-encrypted. */
  requirementsVault?: boolean;
  /** Folder names under a roles/ directory beside the playbook. */
  localRoles?: string[];
}

export interface AnsibleTaskSummary {
  name?: string;
  /** Short module name, e.g. copy for ansible.builtin.copy. */
  module?: string;
  section: 'pre_tasks' | 'tasks' | 'post_tasks' | 'handlers' | 'tasks file';
  loop: boolean;
  /** Number of when: conditions (a list counts each entry). */
  whenCount: number;
  /** The condition itself, only when short enough to speak. */
  whenShort?: string;
  /** Inside a block; rescue/always named when the block has them. */
  inBlock?: string;
  tags: string[];
  /** include_tasks / import_tasks / include_role / import_role. */
  includeKind?: string;
  includeName?: string;
  /** The include path as written contains a Jinja template. */
  includeTemplated?: boolean;
}

export interface AnsiblePlaySummary {
  name?: string;
  hosts?: string;
  become: boolean;
  becomeUser?: string;
  taskCount: number;
  handlerCount: number;
  roles: string[];
  tags: string[];
  varNames: string[];
  vaultVarNames: string[];
  varsFiles: string[];
}

export interface AnsibleInfo {
  kind: 'playbook' | 'tasks';
  plays: AnsiblePlaySummary[];
  /** Every task in order, handlers included at their place. */
  tasks: AnsibleTaskSummary[];
  /** Roles applied by plays plus include_role/import_role names. */
  playbookRoles: string[];
  tags: string[];
  /** import_playbook targets at the top level, as written. */
  importedPlaybooks: string[];
  /** Parallel to importedPlaybooks: path contains a template. */
  importedPlaybooksTemplated: boolean[];
}

export type AnsibleParse =
  | { ok: true; info: AnsibleInfo }
  | { ok: false; vault: true }
  | { ok: false; vault?: false; error: string; line?: number };

export const ANSIBLE_TASK_CAP = 12;
export const ANSIBLE_NAME_CAP = 10;
export const ANSIBLE_INCLUDE_CAP = 8;
export const ANSIBLE_MAX_BYTES = 1024 * 1024;

/** True when the text is a whole-file Ansible Vault document. */
export function isAnsibleVault(text: string): boolean {
  for (const line of text.split(/\r?\n/, 5)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    return trimmed.startsWith('$ANSIBLE_VAULT');
  }
  return false;
}

/** Playbook file names discovery looks for beside the active file. */
export function isAnsiblePlaybookName(fileName: string): boolean {
  const base = fileName.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  return (
    base === 'playbook.yml' ||
    base === 'playbook.yaml' ||
    base === 'site.yml' ||
    base === 'site.yaml' ||
    base === 'main.yml' ||
    base === 'main.yaml'
  );
}

/** A path inside a role's tasks/ or handlers/ folder. */
export function isAnsibleRoleTasksPath(fsPath: string): boolean {
  return /[\\/]roles[\\/][^\\/]+[\\/](?:tasks|handlers)[\\/][^\\/]+\.ya?ml$/i.test(
    fsPath,
  );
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

function truthy(node: DataNode | undefined): boolean {
  const value = scalarOf(node)?.toLowerCase();
  return value === 'true' || value === 'yes' || value === 'on' || value === '1';
}

/**
 * A value safe to speak: Jinja templates collapse to the word
 * "template" (their contents are never expanded), URL query
 * strings (which can carry tokens) are dropped, length capped.
 */
function spokenSafe(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned = value
    .replace(/\{\{[^}]*\}\}/g, 'template')
    .replace(/\{%[^%]*%\}/g, 'template')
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

function joinSpoken(items: string[], language: AnsibleLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

function cappedList(
  items: string[],
  cap: number,
  language: AnsibleLanguage,
): string {
  if (items.length <= cap) {
    return joinSpoken(items, language);
  }
  const rest = items.length - cap;
  const tail = language === 'hi' ? `और बाकी ${rest}` : `and ${rest} more`;
  return `${items.slice(0, cap).join(', ')}, ${tail}`;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

/**
 * Task keys that are not the module: control keywords, loops,
 * conditionals, and the block family. The first remaining key
 * is the module the task calls.
 */
const TASK_RESERVED = new Set([
  'name',
  'when',
  'loop',
  'loop_control',
  'tags',
  'notify',
  'register',
  'vars',
  'become',
  'become_user',
  'become_method',
  'block',
  'rescue',
  'always',
  'ignore_errors',
  'ignore_unreachable',
  'changed_when',
  'failed_when',
  'delegate_to',
  'delegate_facts',
  'run_once',
  'environment',
  'args',
  'check_mode',
  'diff',
  'retries',
  'delay',
  'until',
  'listen',
  'connection',
  'remote_user',
  'gather_facts',
  'no_log',
  'async',
  'poll',
  'timeout',
  'throttle',
  'any_errors_fatal',
  'force_handlers',
  'max_fail_percentage',
  'serial',
  'strategy',
  'order',
  'collections',
  'module_defaults',
  'action',
  'local_action',
]);

const INCLUDE_KINDS = new Set([
  'include_tasks',
  'import_tasks',
  'include_role',
  'import_role',
]);

/** ansible.builtin.copy spoken as copy; plain names unchanged. */
export function shortModuleName(key: string): string {
  const parts = key.split('.');
  return parts[parts.length - 1] || key;
}

function moduleKeyOf(task: DataNode): string | undefined {
  for (const entry of task.children) {
    const key = entry.key;
    if (!key || TASK_RESERVED.has(key) || key.startsWith('with_')) {
      continue;
    }
    return key;
  }
  return undefined;
}

function hasLoop(task: DataNode): boolean {
  return task.children.some(
    (entry) =>
      entry.key === 'loop' || (entry.key?.startsWith('with_') ?? false),
  );
}

/** The file/role an include points at, scalar or mapping form. */
function includeTargetOf(
  task: DataNode,
  kind: string,
): string | undefined {
  const node = child(task, kind);
  const scalar = scalarOf(node);
  if (scalar) {
    return scalar;
  }
  if (node?.valueKind === 'object') {
    return (
      scalarOf(child(node, 'file')) ??
      scalarOf(child(node, 'name')) ??
      scalarOf(child(node, 'role'))
    );
  }
  return undefined;
}

/**
 * Flatten one task list into summaries, recursing into
 * block/rescue/always so inner tasks keep their order and are
 * noted as inside a block.
 */
function collectTasks(
  listNode: DataNode | undefined,
  section: AnsibleTaskSummary['section'],
  into: AnsibleTaskSummary[],
  inBlock?: string,
): void {
  if (listNode?.valueKind !== 'array') {
    return;
  }
  for (const item of listNode.children) {
    if (item.valueKind !== 'object') {
      continue;
    }
    const block = child(item, 'block');
    if (block?.valueKind === 'array') {
      const rescue = child(item, 'rescue');
      const always = child(item, 'always');
      const note =
        rescue && always
          ? 'block with rescue and always'
          : rescue
            ? 'block with rescue'
            : always
              ? 'block with always'
              : 'block';
      collectTasks(block, section, into, note);
      collectTasks(rescue, section, into, note);
      collectTasks(always, section, into, note);
      continue;
    }
    const moduleKey = moduleKeyOf(item);
    const when = stringList(child(item, 'when'));
    const includeKind =
      moduleKey && INCLUDE_KINDS.has(shortModuleName(moduleKey))
        ? shortModuleName(moduleKey)
        : undefined;
    into.push({
      name: spokenSafe(scalarOf(child(item, 'name'))),
      module: moduleKey ? spokenSafe(shortModuleName(moduleKey)) : undefined,
      section,
      loop: hasLoop(item),
      whenCount: when.length,
      whenShort:
        when.length === 1 && when[0].length <= 60
          ? spokenSafe(when[0])
          : undefined,
      inBlock,
      tags: spokenList(stringList(child(item, 'tags'))),
      includeKind,
      includeName: includeKind
        ? spokenSafe(includeTargetOf(item, moduleKey as string))
        : undefined,
      includeTemplated: includeKind
        ? /\{\{|\{%/.test(includeTargetOf(item, moduleKey as string) ?? '')
        : undefined,
    });
  }
}

/** Variable NAMES from a vars: mapping; vault ones split out. */
function varNamesOf(node: DataNode | undefined): {
  names: string[];
  vaultNames: string[];
} {
  const names: string[] = [];
  const vaultNames: string[] = [];
  if (node?.valueKind !== 'object') {
    return { names, vaultNames };
  }
  for (const entry of node.children) {
    if (!entry.key) {
      continue;
    }
    const isVault =
      (entry.valueKind === 'object' &&
        Boolean(child(entry, '__ansible_vault'))) ||
      (entry.scalar?.includes('$ANSIBLE_VAULT') ?? false);
    (isVault ? vaultNames : names).push(entry.key);
  }
  return { names, vaultNames };
}

/** Role names from a play's roles: list, scalar or mapping form. */
function playRolesOf(node: DataNode | undefined): string[] {
  if (node?.valueKind !== 'array') {
    return [];
  }
  const roles: string[] = [];
  for (const item of node.children) {
    const scalar = scalarOf(item);
    if (scalar) {
      roles.push(scalar);
    } else if (item.valueKind === 'object') {
      const name =
        scalarOf(child(item, 'role')) ?? scalarOf(child(item, 'name'));
      if (name) {
        roles.push(name);
      }
    }
  }
  return spokenList(roles);
}

function parseRoot(text: string): DataNode | { error: string; line?: number } {
  const parsed = parseDataDocument(text, 'yaml');
  if (!parsed.ok) {
    return { error: parsed.error, line: parsed.line };
  }
  return parsed.root;
}

function isPlayNode(item: DataNode): boolean {
  return (
    item.valueKind === 'object' &&
    (Boolean(child(item, 'hosts')) ||
      Boolean(child(item, 'import_playbook')))
  );
}

/** True for a YAML list of plays (hosts: keys) or import_playbook. */
export function looksLikeAnsiblePlaybook(text: string): boolean {
  if (isAnsibleVault(text)) {
    return false;
  }
  const root = parseRoot(text);
  if ('error' in root || root.valueKind !== 'array') {
    return false;
  }
  return root.children.some(isPlayNode);
}

/**
 * True for a role tasks/handlers list: items carrying a module
 * key (or a block), none of them plays.
 */
export function looksLikeAnsibleTasks(text: string): boolean {
  if (isAnsibleVault(text)) {
    return false;
  }
  const root = parseRoot(text);
  if ('error' in root || root.valueKind !== 'array' || root.children.length === 0) {
    return false;
  }
  if (root.children.some(isPlayNode)) {
    return false;
  }
  return root.children.every(
    (item) =>
      item.valueKind === 'object' &&
      (Boolean(moduleKeyOf(item)) || Boolean(child(item, 'block'))),
  );
}

export function parseAnsible(text: string): AnsibleParse {
  if (isAnsibleVault(text)) {
    return { ok: false, vault: true };
  }
  const root = parseRoot(text);
  if ('error' in root) {
    return { ok: false, error: root.error, line: root.line };
  }
  if (root.valueKind !== 'array') {
    return {
      ok: false,
      error: 'the top level is not a list of plays or tasks',
      line: root.line,
    };
  }
  const isPlaybook = root.children.some(isPlayNode);
  if (!isPlaybook && !looksLikeAnsibleTasks(text)) {
    return {
      ok: false,
      error: 'no play with a hosts key and no task list was found',
      line: root.line,
    };
  }

  const plays: AnsiblePlaySummary[] = [];
  const tasks: AnsibleTaskSummary[] = [];
  const importedPlaybooks: string[] = [];
  const importedPlaybooksTemplated: boolean[] = [];

  if (!isPlaybook) {
    collectTasks(root, 'tasks file', tasks);
  } else {
    for (const item of root.children) {
      if (item.valueKind !== 'object') {
        continue;
      }
      const imported = scalarOf(child(item, 'import_playbook'));
      if (imported && !child(item, 'hosts')) {
        const name = spokenSafe(imported);
        if (name) {
          importedPlaybooks.push(name);
          importedPlaybooksTemplated.push(/\{\{|\{%/.test(imported));
        }
        continue;
      }
      if (!child(item, 'hosts')) {
        continue;
      }
      const playTasks: AnsibleTaskSummary[] = [];
      collectTasks(child(item, 'pre_tasks'), 'pre_tasks', playTasks);
      collectTasks(child(item, 'tasks'), 'tasks', playTasks);
      collectTasks(child(item, 'post_tasks'), 'post_tasks', playTasks);
      const handlerTasks: AnsibleTaskSummary[] = [];
      collectTasks(child(item, 'handlers'), 'handlers', handlerTasks);
      const vars = varNamesOf(child(item, 'vars'));
      const hostsList = stringList(child(item, 'hosts'));
      plays.push({
        name: spokenSafe(scalarOf(child(item, 'name'))),
        hosts: spokenSafe(hostsList.join(', ')),
        become: truthy(child(item, 'become')),
        becomeUser: spokenSafe(scalarOf(child(item, 'become_user'))),
        taskCount: playTasks.length,
        handlerCount: handlerTasks.length,
        roles: playRolesOf(child(item, 'roles')),
        tags: spokenList(stringList(child(item, 'tags'))),
        varNames: vars.names,
        vaultVarNames: vars.vaultNames,
        varsFiles: spokenList(stringList(child(item, 'vars_files'))),
      });
      tasks.push(...playTasks, ...handlerTasks);
    }
  }

  const includeRoles = tasks
    .filter(
      (task) =>
        (task.includeKind === 'include_role' ||
          task.includeKind === 'import_role') &&
        task.includeName,
    )
    .map((task) => task.includeName as string);
  return {
    ok: true,
    info: {
      kind: isPlaybook ? 'playbook' : 'tasks',
      plays,
      tasks,
      playbookRoles: unique([
        ...plays.flatMap((play) => play.roles),
        ...includeRoles,
      ]),
      tags: unique([
        ...plays.flatMap((play) => play.tags),
        ...tasks.flatMap((task) => task.tags),
      ]),
      importedPlaybooks,
      importedPlaybooksTemplated,
    },
  };
}

/**
 * Local include paths as written, capped — the handler reads
 * these one level deep. Templated paths are marked so they are
 * named, never guessed at. Malformed YAML yields none; the
 * format functions then refuse the file as unreadable.
 */
export function ansibleLocalIncludes(
  text: string,
): { name: string; kind: AnsibleIncludedDoc['kind']; templated: boolean }[] {
  const parsed = parseAnsible(text);
  if (!parsed.ok) {
    return [];
  }
  const out: {
    name: string;
    kind: AnsibleIncludedDoc['kind'];
    templated: boolean;
  }[] = [];
  for (const task of parsed.info.tasks) {
    if (
      (task.includeKind === 'include_tasks' ||
        task.includeKind === 'import_tasks') &&
      task.includeName
    ) {
      out.push({
        name: task.includeName,
        kind: task.includeKind,
        templated: task.includeTemplated ?? false,
      });
    }
  }
  parsed.info.importedPlaybooks.forEach((name, index) => {
    out.push({
      name,
      kind: 'import_playbook',
      templated: parsed.info.importedPlaybooksTemplated[index] ?? false,
    });
  });
  return out.slice(0, ANSIBLE_INCLUDE_CAP);
}

export interface AnsibleRequirements {
  roles: string[];
  collections: string[];
}

/**
 * Role and collection names from a requirements.yml: either the
 * mapping form ({roles: [...], collections: [...]}) or the old
 * bare list of roles. Names only; src/version values unspoken.
 */
export function parseAnsibleRequirements(
  text: string,
): AnsibleRequirements | undefined {
  if (isAnsibleVault(text)) {
    return undefined;
  }
  const root = parseRoot(text);
  if ('error' in root) {
    return undefined;
  }
  const namesOf = (node: DataNode | undefined): string[] => {
    if (node?.valueKind !== 'array') {
      return [];
    }
    const names: string[] = [];
    for (const item of node.children) {
      const scalar = scalarOf(item);
      if (scalar) {
        names.push(scalar);
      } else if (item.valueKind === 'object') {
        const name =
          scalarOf(child(item, 'name')) ??
          scalarOf(child(item, 'src')) ??
          scalarOf(child(item, 'role'));
        if (name) {
          names.push(name);
        }
      }
    }
    return spokenList(names);
  };
  if (root.valueKind === 'array') {
    return { roles: namesOf(root), collections: [] };
  }
  if (root.valueKind === 'object') {
    return {
      roles: namesOf(child(root, 'roles')),
      collections: namesOf(child(root, 'collections')),
    };
  }
  return undefined;
}

function readOnlyTail(language: AnsibleLanguage): string {
  return language === 'hi'
    ? 'मैंने Ansible नहीं चलाया और कहीं connect नहीं किया; यह सिर्फ़ पढ़ना है, offline।'
    : 'I did not run Ansible or connect anywhere; this is read-only and offline.';
}

function vaultSentence(
  fileName: string,
  language: AnsibleLanguage,
): string {
  return language === 'hi'
    ? `${fileName} Ansible Vault से encrypted है, इसलिए मैंने उसे आगे नहीं पढ़ा। ${readOnlyTail(language)}`
    : `${fileName} is Ansible Vault encrypted, so I did not read it further. ${readOnlyTail(language)}`;
}

function unreadableSentence(
  fileName: string,
  error: string,
  line: number | undefined,
  language: AnsibleLanguage,
): string {
  const where = line !== undefined ? ` at line ${line + 1}` : '';
  return language === 'hi'
    ? `${fileName} पढ़ा नहीं जा सका: malformed YAML${where ? `, line ${line! + 1} पर` : ''} (${error})। ${readOnlyTail(language)}`
    : `${fileName} is unreadable: malformed YAML${where}: ${error}. ${readOnlyTail(language)}`;
}

/** How one followed (or not followed) include is spoken. */
function includeSentence(
  doc: AnsibleIncludedDoc,
  language: AnsibleLanguage,
): string {
  const hi = language === 'hi';
  if (doc.problem === 'vault') {
    return hi
      ? `${doc.kind} ${doc.name} vault encrypted है, आगे नहीं पढ़ा`
      : `${doc.kind} ${doc.name} is vault encrypted, not read further`;
  }
  if (doc.problem) {
    const reason =
      doc.problem === 'missing'
        ? hi
          ? 'file नहीं मिली'
          : 'file not found'
        : doc.problem === 'tooLarge'
          ? hi
            ? 'एक megabyte से बड़ी है'
            : 'over one megabyte'
          : doc.problem === 'outside'
            ? hi
              ? 'workspace के बाहर है'
              : 'outside the workspace'
            : hi
              ? 'path में template है'
              : 'the path is templated';
    return hi
      ? `${doc.kind} ${doc.name} सिर्फ़ नाम से बताया, follow नहीं किया (${reason})`
      : `${doc.kind} ${doc.name} named only, not followed (${reason})`;
  }
  const inner = doc.text ? parseAnsible(doc.text) : undefined;
  if (inner?.ok && doc.kind === 'import_playbook') {
    return hi
      ? `${doc.kind} ${doc.name} पढ़ा, उसमें ${inner.info.plays.length} plays हैं`
      : `${doc.kind} ${doc.name} read, with ${inner.info.plays.length} ${inner.info.plays.length === 1 ? 'play' : 'plays'}`;
  }
  if (inner?.ok) {
    return hi
      ? `${doc.kind} ${doc.name} पढ़ा, उसमें ${inner.info.tasks.length} tasks हैं`
      : `${doc.kind} ${doc.name} read, with ${inner.info.tasks.length} ${inner.info.tasks.length === 1 ? 'task' : 'tasks'}`;
  }
  return hi
    ? `${doc.kind} ${doc.name} पढ़ा, पर वह tasks की list नहीं लगी`
    : `${doc.kind} ${doc.name} read, but it did not look like a task list`;
}

function includeSentences(
  context: AnsibleContext,
  language: AnsibleLanguage,
): string[] {
  return (context.included ?? []).map((doc) =>
    includeSentence(doc, language),
  );
}

export function formatAnsibleExplain(
  text: string,
  language: AnsibleLanguage,
  fileName: string,
  context: AnsibleContext = {},
): string {
  const hi = language === 'hi';
  const parsed = parseAnsible(text);
  if (!parsed.ok) {
    return parsed.vault
      ? vaultSentence(fileName, language)
      : unreadableSentence(fileName, parsed.error, parsed.line, language);
  }
  const { info } = parsed;
  const parts: string[] = [];
  if (info.kind === 'tasks') {
    const modules = unique(
      info.tasks
        .map((task) => task.module)
        .filter((module): module is string => Boolean(module)),
    );
    parts.push(
      hi
        ? `${fileName} एक Ansible tasks file है, जिसमें ${info.tasks.length} tasks हैं।`
        : `${fileName} is an Ansible tasks file with ${info.tasks.length} ${info.tasks.length === 1 ? 'task' : 'tasks'}.`,
    );
    if (modules.length > 0) {
      parts.push(
        hi
          ? `Modules: ${cappedList(modules, ANSIBLE_NAME_CAP, language)}।`
          : `Modules used: ${cappedList(modules, ANSIBLE_NAME_CAP, language)}.`,
      );
    }
  } else {
    parts.push(
      hi
        ? `${fileName} एक Ansible playbook है, जिसमें ${info.plays.length} ${info.plays.length === 1 ? 'play' : 'plays'} हैं।`
        : `${fileName} is an Ansible playbook with ${info.plays.length} ${info.plays.length === 1 ? 'play' : 'plays'}.`,
    );
    info.plays.forEach((play, index) => {
      const bits: string[] = [];
      const label = play.name
        ? hi
          ? `Play ${index + 1}, "${play.name}"`
          : `Play ${index + 1}, "${play.name}"`
        : `Play ${index + 1}`;
      bits.push(
        play.hosts
          ? hi
            ? `${label} hosts ${play.hosts} पर चलता है`
            : `${label} runs on hosts ${play.hosts}`
          : label,
      );
      if (play.become) {
        bits.push(
          play.becomeUser
            ? hi
              ? `become चालू है, user ${play.becomeUser} (sudo)`
              : `become is on, as user ${play.becomeUser} (sudo)`
            : hi
              ? 'become चालू है (sudo)'
              : 'become is on (sudo)',
        );
      }
      bits.push(
        hi
          ? `${play.taskCount} tasks और ${play.handlerCount} handlers`
          : `${play.taskCount} ${play.taskCount === 1 ? 'task' : 'tasks'} and ${play.handlerCount} ${play.handlerCount === 1 ? 'handler' : 'handlers'}`,
      );
      if (play.roles.length > 0) {
        bits.push(
          hi
            ? `roles: ${cappedList(play.roles, ANSIBLE_NAME_CAP, language)}`
            : `roles applied: ${cappedList(play.roles, ANSIBLE_NAME_CAP, language)}`,
        );
      }
      if (play.varNames.length > 0) {
        bits.push(
          hi
            ? `vars के नाम: ${cappedList(play.varNames, ANSIBLE_NAME_CAP, language)} (values नहीं पढ़ीं)`
            : `var names: ${cappedList(play.varNames, ANSIBLE_NAME_CAP, language)} (values not read)`,
        );
      }
      if (play.vaultVarNames.length > 0) {
        bits.push(
          hi
            ? `vault vars: ${cappedList(play.vaultVarNames, ANSIBLE_NAME_CAP, language)}`
            : `vault vars: ${cappedList(play.vaultVarNames, ANSIBLE_NAME_CAP, language)}`,
        );
      }
      if (play.varsFiles.length > 0) {
        bits.push(
          hi
            ? `vars_files: ${cappedList(play.varsFiles, ANSIBLE_NAME_CAP, language)}`
            : `vars_files: ${cappedList(play.varsFiles, ANSIBLE_NAME_CAP, language)}`,
        );
      }
      parts.push(`${bits.join('; ')}${hi ? '।' : '.'}`);
    });
    if (info.importedPlaybooks.length > 0 && !(context.included?.length)) {
      parts.push(
        hi
          ? `import_playbook: ${cappedList(info.importedPlaybooks, ANSIBLE_NAME_CAP, language)}।`
          : `Imported playbooks: ${cappedList(info.importedPlaybooks, ANSIBLE_NAME_CAP, language)}.`,
      );
    }
  }
  if (info.tags.length > 0) {
    parts.push(
      hi
        ? `Tags: ${cappedList(info.tags, ANSIBLE_NAME_CAP, language)}।`
        : `Tags: ${cappedList(info.tags, ANSIBLE_NAME_CAP, language)}.`,
    );
  }
  for (const sentence of includeSentences(context, language)) {
    parts.push(`${sentence}${hi ? '।' : '.'}`);
  }
  if (context.localRoles && context.localRoles.length > 0) {
    parts.push(
      hi
        ? `पास में roles folder में ${context.localRoles.length} local roles हैं: ${cappedList(context.localRoles, ANSIBLE_NAME_CAP, language)}।`
        : `A roles folder beside it holds ${context.localRoles.length} local ${context.localRoles.length === 1 ? 'role' : 'roles'}: ${cappedList(context.localRoles, ANSIBLE_NAME_CAP, language)}.`,
    );
  }
  parts.push(readOnlyTail(language));
  return parts.join(' ');
}

function taskLine(
  task: AnsibleTaskSummary,
  index: number,
  language: AnsibleLanguage,
): string {
  const hi = language === 'hi';
  const bits: string[] = [];
  if (task.module) {
    bits.push(hi ? `module ${task.module}` : `module ${task.module}`);
  }
  if (task.section === 'handlers') {
    bits.push(hi ? 'handler है' : 'a handler');
  } else if (task.section === 'pre_tasks' || task.section === 'post_tasks') {
    bits.push(task.section);
  }
  if (task.inBlock) {
    bits.push(hi ? `${task.inBlock} के अंदर` : `inside a ${task.inBlock}`);
  }
  if (task.loop) {
    bits.push(hi ? 'loop के साथ' : 'with a loop');
  }
  if (task.whenCount > 0) {
    bits.push(
      task.whenShort
        ? `when: ${task.whenShort}`
        : hi
          ? `${task.whenCount} when conditions (लंबी हैं, verbatim नहीं पढ़ीं)`
          : `${task.whenCount} when ${task.whenCount === 1 ? 'condition' : 'conditions'} (long, not read verbatim)`,
    );
  }
  if (task.includeKind && task.includeName) {
    bits.push(`${task.includeKind} ${task.includeName}`);
  }
  const name = task.name ?? (hi ? 'बिना नाम का task' : 'unnamed task');
  return bits.length > 0
    ? `${index + 1}. ${name} (${bits.join(', ')})`
    : `${index + 1}. ${name}`;
}

export function formatAnsibleTasks(
  text: string,
  language: AnsibleLanguage,
  fileName: string,
  context: AnsibleContext = {},
): string {
  const hi = language === 'hi';
  const parsed = parseAnsible(text);
  if (!parsed.ok) {
    return parsed.vault
      ? vaultSentence(fileName, language)
      : unreadableSentence(fileName, parsed.error, parsed.line, language);
  }
  const { info } = parsed;
  const parts: string[] = [
    hi
      ? `${fileName} में ${info.tasks.length} tasks हैं, क्रम से:`
      : `${fileName} has ${info.tasks.length} ${info.tasks.length === 1 ? 'task' : 'tasks'}, in order:`,
  ];
  const shown = info.tasks.slice(0, ANSIBLE_TASK_CAP);
  parts.push(
    shown.map((task, index) => taskLine(task, index, language)).join('; ') +
      (hi ? '।' : '.'),
  );
  if (info.tasks.length > shown.length) {
    const rest = info.tasks.length - shown.length;
    parts.push(
      hi ? `और बाकी ${rest} tasks।` : `And ${rest} more ${rest === 1 ? 'task' : 'tasks'}.`,
    );
  }
  // Tasks from followed includes, one level, marked by source.
  for (const doc of context.included ?? []) {
    if (doc.problem || !doc.text || doc.kind === 'import_playbook') {
      if (doc.problem) {
        parts.push(`${includeSentence(doc, language)}${hi ? '।' : '.'}`);
      }
      continue;
    }
    const inner = parseAnsible(doc.text);
    if (inner.ok && inner.info.tasks.length > 0) {
      const innerShown = inner.info.tasks.slice(0, ANSIBLE_TASK_CAP);
      parts.push(
        (hi
          ? `${doc.name} से ${inner.info.tasks.length} tasks: `
          : `From ${doc.name}, ${inner.info.tasks.length} ${inner.info.tasks.length === 1 ? 'task' : 'tasks'}: `) +
          innerShown
            .map((task, index) => taskLine(task, index, language))
            .join('; ') +
          (hi ? '।' : '.'),
      );
    }
  }
  parts.push(readOnlyTail(language));
  return parts.join(' ');
}

export function formatAnsibleRoles(
  text: string,
  language: AnsibleLanguage,
  fileName: string,
  context: AnsibleContext = {},
): string {
  const hi = language === 'hi';
  const parsed = parseAnsible(text);
  if (!parsed.ok) {
    return parsed.vault
      ? vaultSentence(fileName, language)
      : unreadableSentence(fileName, parsed.error, parsed.line, language);
  }
  const { info } = parsed;
  const parts: string[] = [];
  if (info.playbookRoles.length > 0) {
    parts.push(
      hi
        ? `${fileName} से roles: ${cappedList(info.playbookRoles, ANSIBLE_NAME_CAP, language)}।`
        : `Roles from ${fileName}: ${cappedList(info.playbookRoles, ANSIBLE_NAME_CAP, language)}.`,
    );
  } else {
    parts.push(
      hi
        ? `${fileName} में कोई role apply नहीं होता।`
        : `${fileName} applies no roles itself.`,
    );
  }
  const requirementsName = context.requirementsName ?? 'requirements.yml';
  if (context.requirementsVault) {
    parts.push(
      hi
        ? `${requirementsName} vault encrypted है, आगे नहीं पढ़ा।`
        : `${requirementsName} is vault encrypted, not read further.`,
    );
  } else if (context.requirementsText !== undefined) {
    const requirements = parseAnsibleRequirements(context.requirementsText);
    if (!requirements) {
      parts.push(
        hi
          ? `${requirementsName} पढ़ा नहीं जा सका।`
          : `${requirementsName} was unreadable.`,
      );
    } else {
      if (requirements.roles.length > 0) {
        parts.push(
          hi
            ? `${requirementsName} से roles: ${cappedList(requirements.roles, ANSIBLE_NAME_CAP, language)}।`
            : `Roles from ${requirementsName}: ${cappedList(requirements.roles, ANSIBLE_NAME_CAP, language)}.`,
        );
      }
      if (requirements.collections.length > 0) {
        parts.push(
          hi
            ? `${requirementsName} से collections: ${cappedList(requirements.collections, ANSIBLE_NAME_CAP, language)}।`
            : `Collections from ${requirementsName}: ${cappedList(requirements.collections, ANSIBLE_NAME_CAP, language)}.`,
        );
      }
      if (
        requirements.roles.length === 0 &&
        requirements.collections.length === 0
      ) {
        parts.push(
          hi
            ? `${requirementsName} में कोई role या collection नहीं है।`
            : `${requirementsName} lists no roles or collections.`,
        );
      }
    }
  }
  if (context.localRoles && context.localRoles.length > 0) {
    parts.push(
      hi
        ? `Local roles folder से: ${cappedList(context.localRoles, ANSIBLE_NAME_CAP, language)}।`
        : `Local roles folder: ${cappedList(context.localRoles, ANSIBLE_NAME_CAP, language)}.`,
    );
  }
  parts.push(readOnlyTail(language));
  return parts.join(' ');
}

export function formatAnsibleNoFile(
  openName: string | undefined,
  language: AnsibleLanguage,
): string {
  const hi = language === 'hi';
  if (hi) {
    return openName
      ? `कोई Ansible playbook नहीं मिला: ${openName} playbook या tasks file नहीं लगी, और पास में या workspace root तक playbook.yml, site.yml या main.yml नहीं मिली। ${readOnlyTail(language)}`
      : `कोई Ansible playbook नहीं मिला: workspace में playbook.yml, site.yml या main.yml नहीं मिली। ${readOnlyTail(language)}`;
  }
  return openName
    ? `No Ansible playbook found: ${openName} does not look like a playbook or tasks file, and no playbook.yml, site.yml or main.yml sits beside it up to the workspace root. ${readOnlyTail(language)}`
    : `No Ansible playbook found: no playbook.yml, site.yml or main.yml in the workspace. ${readOnlyTail(language)}`;
}

export function formatAnsibleTooLarge(
  fileName: string,
  language: AnsibleLanguage,
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा। ${readOnlyTail(language)}`
    : `${fileName} is over one megabyte, so I did not read it. ${readOnlyTail(language)}`;
}

export function formatAnsibleVault(
  fileName: string,
  language: AnsibleLanguage,
): string {
  return vaultSentence(fileName, language);
}
