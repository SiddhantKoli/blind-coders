/**
 * pre-commit config reader — pure TypeScript, no VS Code
 * dependency.
 *
 * A .pre-commit-config.yaml decides which hooks run before a
 * commit is allowed through, but its meaning lives in nested
 * YAML: which repos the hooks come from, at what rev, and —
 * the question that matters at commit time — which hooks
 * actually run on commit, which only run manually, and which
 * have no stages of their own so a default decides for them.
 * This module turns that file into spoken answers: explain the
 * config, list its hooks repo by repo, or say what runs on
 * commit.
 *
 * Parsing reuses jsonNavPure's YAML scanner (parseDataDocument),
 * the same focused-YAML approach as the GitLab CI and Ansible
 * readers, so flow lists and malformed-YAML line numbers behave
 * exactly as JSON/YAML key navigation does. No new dependency.
 * YAML anchors and merge keys are not resolved.
 *
 * Read-only and offline: hooks are never installed and never
 * run, nothing is fetched, a repo URL is spoken as its host
 * only (credentials, path and query string are stripped, so a
 * token embedded in the URL cannot leak), hook args are a
 * count only, and a local hook's entry is summarized as its
 * first program — the full entry is never read aloud when it
 * carries arguments. Asked in Hindi, answers are spoken in
 * Hindi (Devanagari), hook ids and stage names staying as
 * written in the file.
 */

import { parseDataDocument } from './jsonNavPure';
import type { DataNode } from './jsonNavPure';
import { firstProgram } from './gitlabCiPure';

export type PrecommitLanguage = 'en' | 'hi';

export interface PrecommitHook {
  id: string;
  alias?: string;
  /** Stages as written; empty when the hook sets none. */
  stages: string[];
  /** Count of args, undefined when no args key is set. */
  argCount?: number;
  files?: string;
  exclude?: string;
  language?: string;
  /** First program of entry, never the full entry. */
  entryProgram?: string;
  additionalDependencyCount?: number;
}

export interface PrecommitRepo {
  /** repo value as written (local, meta, a URL or a path). */
  repo: string;
  /** Host only for URLs; undefined for local/meta/paths. */
  host?: string;
  local: boolean;
  meta: boolean;
  rev?: string;
  hooks: PrecommitHook[];
}

export interface PrecommitInfo {
  repos: PrecommitRepo[];
  hookCount: number;
  defaultStages: string[];
  /** language -> version, from default_language_version. */
  defaultLanguageVersions: { language: string; version: string }[];
  ciPresent: boolean;
  ciAutofixPrs?: boolean;
  ciSkip: string[];
  ciAutoupdateSchedule?: string;
  exclude?: string;
  files?: string;
  failFast?: boolean;
  problems: string[];
}

export type PrecommitParse =
  | { ok: true; info: PrecommitInfo }
  | { ok: false; error: string; line?: number };

export const PRECOMMIT_REPO_CAP = 10;
export const PRECOMMIT_HOOK_CAP = 12;
export const PRECOMMIT_NAME_CAP = 10;

/** True for a .pre-commit-config.yaml / .yml file name. */
export function isPrecommitName(fileName: string): boolean {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return /^\.pre-commit-config\.ya?ml$/i.test(base);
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
 * word "variable", URL query strings (which can carry tokens)
 * are dropped, and the length is capped.
 */
function spokenSafe(
  value: string | undefined,
  cap = 80,
): string | undefined {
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
  return cleaned.length > cap ? `${cleaned.slice(0, cap)}…` : cleaned;
}

function spokenList(values: string[]): string[] {
  return values
    .map((value) => spokenSafe(value))
    .filter((value): value is string => Boolean(value));
}

function joinSpoken(items: string[], language: PrecommitLanguage): string {
  if (items.length <= 1) {
    return items[0] ?? '';
  }
  const and = language === 'hi' ? 'और' : 'and';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

function cappedList(
  items: string[],
  cap: number,
  language: PrecommitLanguage,
): string {
  if (items.length <= cap) {
    return joinSpoken(items, language);
  }
  const rest = items.length - cap;
  const tail = language === 'hi' ? `और बाकी ${rest}` : `and ${rest} more`;
  return `${items.slice(0, cap).join(', ')}, ${tail}`;
}

/**
 * The host of a repo URL, and nothing else: scheme, any
 * userinfo credentials, port, path and query are all dropped,
 * so https://user:token@github.com/org/repo.git is spoken as
 * github.com. scp-like git@github.com:org/repo.git likewise.
 * local, meta and plain paths have no host.
 */
export function repoHost(repo: string): string | undefined {
  const value = repo.trim();
  if (!value || value === 'local' || value === 'meta') {
    return undefined;
  }
  const scheme = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/(?:[^/@]*@)?([^/:?#]+)/.exec(
    value,
  );
  if (scheme) {
    return scheme[1].toLowerCase();
  }
  const scp = /^(?:[^/@:]+@)?([A-Za-z0-9.-]+\.[A-Za-z]{2,}):/.exec(value);
  if (scp && !value.startsWith('.') && !value.startsWith('/')) {
    return scp[1].toLowerCase();
  }
  const bare = /^([A-Za-z0-9.-]+\.[A-Za-z]{2,})(?:\/|$)/.exec(value);
  if (bare && !value.startsWith('.')) {
    return bare[1].toLowerCase();
  }
  return undefined;
}

function boolOf(node: DataNode | undefined): boolean | undefined {
  const value = scalarOf(node)?.toLowerCase();
  if (value === 'true' || value === 'yes' || value === 'on') {
    return true;
  }
  if (value === 'false' || value === 'no' || value === 'off') {
    return false;
  }
  return undefined;
}

function countOf(node: DataNode | undefined): number | undefined {
  if (!node) {
    return undefined;
  }
  if (node.valueKind === 'array') {
    return node.children.length;
  }
  return scalarOf(node) ? 1 : 0;
}

function parseHook(node: DataNode): PrecommitHook | undefined {
  if (node.valueKind !== 'object') {
    return undefined;
  }
  const id = spokenSafe(scalarOf(child(node, 'id')));
  if (!id) {
    return undefined;
  }
  const entry = scalarOf(child(node, 'entry'));
  return {
    id,
    alias: spokenSafe(scalarOf(child(node, 'alias'))),
    stages: spokenList(stringList(child(node, 'stages'))),
    argCount: countOf(child(node, 'args')),
    files: spokenSafe(scalarOf(child(node, 'files')), 60),
    exclude: spokenSafe(scalarOf(child(node, 'exclude')), 60),
    language: spokenSafe(scalarOf(child(node, 'language'))),
    entryProgram: entry ? firstProgram(entry) : undefined,
    additionalDependencyCount: countOf(
      child(node, 'additional_dependencies'),
    ),
  };
}

/** Parse a pre-commit config document. */
export function parsePrecommit(text: string): PrecommitParse {
  const parsed = parseDataDocument(text, 'yaml');
  if (!parsed.ok) {
    return { ok: false, error: parsed.error, line: parsed.line };
  }
  const root = parsed.root;
  if (root.valueKind !== 'object') {
    return {
      ok: false,
      error: 'the top level is not a mapping',
      line: root.line,
    };
  }
  const problems: string[] = [];
  const repos: PrecommitRepo[] = [];
  const reposNode = child(root, 'repos');
  if (reposNode && reposNode.valueKind !== 'array') {
    problems.push('repos is not a list');
  }
  for (const entry of reposNode?.valueKind === 'array'
    ? reposNode.children
    : []) {
    if (entry.valueKind !== 'object') {
      problems.push('a repos entry is not a mapping');
      continue;
    }
    const repo = scalarOf(child(entry, 'repo'));
    if (!repo) {
      problems.push('a repos entry has no repo');
      continue;
    }
    const hooksNode = child(entry, 'hooks');
    if (hooksNode && hooksNode.valueKind !== 'array') {
      problems.push(`hooks of ${repoHost(repo) ?? repo} is not a list`);
    }
    const hooks: PrecommitHook[] = [];
    for (const hookNode of hooksNode?.valueKind === 'array'
      ? hooksNode.children
      : []) {
      const hook = parseHook(hookNode);
      if (hook) {
        hooks.push(hook);
      } else {
        problems.push('a hook has no id');
      }
    }
    repos.push({
      repo,
      host: repoHost(repo),
      local: repo === 'local',
      meta: repo === 'meta',
      rev: spokenSafe(scalarOf(child(entry, 'rev'))),
      hooks,
    });
  }

  const languageVersions: { language: string; version: string }[] = [];
  const dlv = child(root, 'default_language_version');
  if (dlv?.valueKind === 'object') {
    for (const entry of dlv.children) {
      const version = spokenSafe(scalarOf(entry));
      if (entry.key && version) {
        languageVersions.push({ language: entry.key, version });
      }
    }
  }

  const ci = child(root, 'ci');
  return {
    ok: true,
    info: {
      repos,
      hookCount: repos.reduce((sum, repo) => sum + repo.hooks.length, 0),
      defaultStages: spokenList(stringList(child(root, 'default_stages'))),
      defaultLanguageVersions: languageVersions,
      ciPresent: ci !== undefined,
      ciAutofixPrs:
        ci?.valueKind === 'object'
          ? boolOf(child(ci, 'autofix_prs'))
          : undefined,
      ciSkip:
        ci?.valueKind === 'object'
          ? spokenList(stringList(child(ci, 'skip')))
          : [],
      ciAutoupdateSchedule:
        ci?.valueKind === 'object'
          ? spokenSafe(scalarOf(child(ci, 'autoupdate_schedule')))
          : undefined,
      exclude: spokenSafe(scalarOf(child(root, 'exclude')), 60),
      files: spokenSafe(scalarOf(child(root, 'files')), 60),
      failFast: boolOf(child(root, 'fail_fast')),
      problems,
    },
  };
}

function readOnlyTail(language: PrecommitLanguage): string {
  return language === 'hi'
    ? 'मैंने कोई hook install या run नहीं किया; यह सिर्फ़ पढ़ना है, offline।'
    : 'I did not install or run any hooks; this is read-only and offline.';
}

function malformedSpoken(
  fileName: string,
  error: string,
  line: number | undefined,
  language: PrecommitLanguage,
): string {
  const lineText =
    line !== undefined
      ? language === 'hi'
        ? ` line ${line + 1} पर`
        : ` at line ${line + 1}`
      : '';
  return language === 'hi'
    ? `${fileName} पढ़ा नहीं जा सकता: YAML सही नहीं है${lineText}: ${error}। पहले इसे ठीक कीजिए, फिर मैं pre-commit config समझाऊँगा। मैंने कोई hook install या run नहीं किया।`
    : `${fileName} is unreadable: the YAML is not valid${lineText}: ${error}. Fix that first and I will explain the pre-commit config. I did not install or run any hooks.`;
}

function problemSentences(
  info: PrecommitInfo,
  language: PrecommitLanguage,
): string[] {
  if (info.problems.length === 0) {
    return [];
  }
  const unique = [...new Set(info.problems)];
  return [
    language === 'hi'
      ? `ध्यान दें: ${cappedList(unique, 6, language)}।`
      : `Note: ${cappedList(unique, 6, language)}.`,
  ];
}

/** "Explain this pre-commit config" — counts, defaults, ci, exclude. */
export function formatPrecommitExplain(
  text: string,
  language: PrecommitLanguage = 'en',
  fileName = '.pre-commit-config.yaml',
): string {
  const hi = language === 'hi';
  const parsed = parsePrecommit(text);
  if (!parsed.ok) {
    return malformedSpoken(fileName, parsed.error, parsed.line, language);
  }
  const info = parsed.info;
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `यह ${fileName} है, एक pre-commit config।`
      : `This is ${fileName}, a pre-commit config.`,
  );
  const localCount = info.repos.filter((repo) => repo.local).length;
  sentences.push(
    hi
      ? `इसमें ${info.repos.length} repos और कुल ${info.hookCount} hooks हैं${localCount > 0 ? `, जिनमें ${localCount} local ${localCount === 1 ? 'repo है' : 'repos हैं'}` : ''}।`
      : `It has ${info.repos.length} ${info.repos.length === 1 ? 'repo' : 'repos'} and ${info.hookCount} ${info.hookCount === 1 ? 'hook' : 'hooks'} in total${localCount > 0 ? `, ${localCount} of them local` : ''}.`,
  );
  sentences.push(
    info.defaultStages.length > 0
      ? hi
        ? `Default stages set हैं: ${joinSpoken(info.defaultStages, language)}। जिन hooks के अपने stages नहीं हैं, वे इन्हीं stages पर चलते हैं।`
        : `The default stages are set to ${joinSpoken(info.defaultStages, language)}. Hooks with no stages of their own run at those stages.`
      : hi
        ? 'कोई default_stages set नहीं है, इसलिए जिन hooks के अपने stages नहीं हैं, वे pre-commit के default stages पर चलते हैं।'
        : "No default_stages are set, so hooks with no stages of their own run at pre-commit's default stages.",
  );
  sentences.push(
    info.defaultLanguageVersions.length > 0
      ? hi
        ? `Default language version: ${cappedList(info.defaultLanguageVersions.map((entry) => `${entry.language} ${entry.version}`), PRECOMMIT_NAME_CAP, language)}।`
        : `Default language versions: ${cappedList(info.defaultLanguageVersions.map((entry) => `${entry.language} ${entry.version}`), PRECOMMIT_NAME_CAP, language)}.`
      : hi
        ? 'कोई default language version set नहीं है।'
        : 'No default language version is set.',
  );
  if (info.ciPresent) {
    const autofix =
      info.ciAutofixPrs === undefined
        ? hi
          ? 'autofix_prs set नहीं है'
          : 'autofix_prs is not set'
        : hi
          ? `autofix_prs ${info.ciAutofixPrs ? 'चालू है' : 'बंद है'}`
          : `autofix_prs is ${info.ciAutofixPrs ? 'on' : 'off'}`;
    const skip =
      info.ciSkip.length > 0
        ? hi
          ? `ci में skip किए गए hooks: ${cappedList(info.ciSkip, PRECOMMIT_NAME_CAP, language)}`
          : `hooks skipped in ci: ${cappedList(info.ciSkip, PRECOMMIT_NAME_CAP, language)}`
        : hi
          ? 'ci में कोई hook skip नहीं है'
          : 'no hooks are skipped in ci';
    const schedule = info.ciAutoupdateSchedule
      ? hi
        ? `, autoupdate schedule ${info.ciAutoupdateSchedule}`
        : `, autoupdate schedule ${info.ciAutoupdateSchedule}`
      : '';
    sentences.push(
      hi
        ? `ci section मौजूद है: ${autofix}, ${skip}${schedule}।`
        : `A ci section is present: ${autofix}, ${skip}${schedule}.`,
    );
  } else {
    sentences.push(
      hi
        ? 'कोई ci section नहीं है, इसलिए pre-commit.ci के लिए कोई autofix या skip set नहीं है।'
        : 'There is no ci section, so no autofix or skip is set for pre-commit.ci.',
    );
  }
  sentences.push(
    info.exclude
      ? hi
        ? `Top-level exclude pattern मौजूद है: ${info.exclude}।`
        : `A top-level exclude pattern is present: ${info.exclude}.`
      : hi
        ? 'कोई top-level exclude pattern नहीं है।'
        : 'There is no top-level exclude pattern.',
  );
  if (info.files) {
    sentences.push(
      hi
        ? `Top-level files pattern भी है: ${info.files}।`
        : `A top-level files pattern is also present: ${info.files}.`,
    );
  }
  if (info.failFast) {
    sentences.push(
      hi
        ? 'fail_fast चालू है, इसलिए पहला hook fail होते ही बाकी रुक जाते हैं।'
        : 'fail_fast is on, so the run stops at the first failing hook.',
    );
  }
  sentences.push(...problemSentences(info, language));
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

function describeHook(
  hook: PrecommitHook,
  language: PrecommitLanguage,
): string {
  const hi = language === 'hi';
  const parts: string[] = [];
  if (hook.alias && hook.alias !== hook.id) {
    parts.push(hi ? `alias ${hook.alias}` : `alias ${hook.alias}`);
  }
  if (hook.stages.length > 0) {
    parts.push(
      hi
        ? `stages ${joinSpoken(hook.stages, language)}`
        : `stages ${joinSpoken(hook.stages, language)}`,
    );
  }
  if (hook.argCount !== undefined) {
    parts.push(
      hi
        ? `${hook.argCount} args`
        : `${hook.argCount} ${hook.argCount === 1 ? 'arg' : 'args'}`,
    );
  }
  if (hook.files) {
    parts.push(`files ${hook.files}`);
  }
  if (hook.exclude) {
    parts.push(`exclude ${hook.exclude}`);
  }
  if (hook.language) {
    parts.push(hi ? `language ${hook.language}` : `language ${hook.language}`);
  }
  if (hook.entryProgram) {
    parts.push(
      hi
        ? `entry की शुरुआत ${hook.entryProgram} से`
        : `entry starts with ${hook.entryProgram}`,
    );
  }
  if (
    hook.additionalDependencyCount !== undefined &&
    hook.additionalDependencyCount > 0
  ) {
    parts.push(
      hi
        ? `${hook.additionalDependencyCount} additional dependencies`
        : `${hook.additionalDependencyCount} additional ${hook.additionalDependencyCount === 1 ? 'dependency' : 'dependencies'}`,
    );
  }
  return parts.length > 0 ? `${hook.id} (${parts.join('; ')})` : hook.id;
}

function repoLabel(
  repo: PrecommitRepo,
  language: PrecommitLanguage,
): string {
  const hi = language === 'hi';
  if (repo.local) {
    return hi ? 'local repo' : 'a local repo';
  }
  if (repo.meta) {
    return hi ? 'meta repo' : 'the meta repo';
  }
  if (repo.host) {
    return hi ? `${repo.host} से repo` : `a repo from ${repo.host}`;
  }
  return hi ? 'एक local path से repo' : 'a repo from a local path';
}

/** "List pre-commit hooks" — per repo, host only, capped. */
export function formatPrecommitHooks(
  text: string,
  language: PrecommitLanguage = 'en',
  fileName = '.pre-commit-config.yaml',
): string {
  const hi = language === 'hi';
  const parsed = parsePrecommit(text);
  if (!parsed.ok) {
    return malformedSpoken(fileName, parsed.error, parsed.line, language);
  }
  const info = parsed.info;
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `इस pre-commit config में ${info.repos.length} repos और ${info.hookCount} hooks हैं।`
      : `This pre-commit config has ${info.repos.length} ${info.repos.length === 1 ? 'repo' : 'repos'} and ${info.hookCount} ${info.hookCount === 1 ? 'hook' : 'hooks'}.`,
  );
  info.repos.slice(0, PRECOMMIT_REPO_CAP).forEach((repo, index) => {
    const rev = repo.local || repo.meta
      ? ''
      : repo.rev
        ? hi
          ? `, rev ${repo.rev}`
          : `, rev ${repo.rev}`
        : hi
          ? ', कोई rev pinned नहीं है'
          : ', no rev pinned';
    const hooks = repo.hooks
      .slice(0, PRECOMMIT_HOOK_CAP)
      .map((hook) => describeHook(hook, language));
    const rest = repo.hooks.length - hooks.length;
    const hookText =
      repo.hooks.length === 0
        ? hi
          ? 'कोई hook नहीं'
          : 'no hooks'
        : `${hooks.join(', ')}${rest > 0 ? (hi ? `, और बाकी ${rest} hooks` : `, and ${rest} more hooks`) : ''}`;
    sentences.push(
      hi
        ? `Repo ${index + 1}, ${repoLabel(repo, language)}${rev}, ${repo.hooks.length} hooks: ${hookText}।`
        : `Repo ${index + 1}, ${repoLabel(repo, language)}${rev}, ${repo.hooks.length} ${repo.hooks.length === 1 ? 'hook' : 'hooks'}: ${hookText}.`,
    );
  });
  if (info.repos.length > PRECOMMIT_REPO_CAP) {
    sentences.push(
      hi
        ? `और बाकी ${info.repos.length - PRECOMMIT_REPO_CAP} repos हैं।`
        : `And ${info.repos.length - PRECOMMIT_REPO_CAP} more repos.`,
    );
  }
  sentences.push(...problemSentences(info, language));
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

/** commit, or its newer pre-commit spelling, counts as commit. */
function isCommitStage(stage: string): boolean {
  const normalized = stage.toLowerCase();
  return normalized === 'commit' || normalized === 'pre-commit';
}

/** "What hooks run on commit" — explicit, defaulted, manual-only. */
export function formatPrecommitCommitHooks(
  text: string,
  language: PrecommitLanguage = 'en',
  fileName = '.pre-commit-config.yaml',
): string {
  const hi = language === 'hi';
  const parsed = parsePrecommit(text);
  if (!parsed.ok) {
    return malformedSpoken(fileName, parsed.error, parsed.line, language);
  }
  const info = parsed.info;
  const explicit: string[] = [];
  const viaDefaultStages: string[] = [];
  const viaPrecommitDefault: string[] = [];
  const manualOnly: string[] = [];
  const otherStages: string[] = [];
  const defaultedAway: string[] = [];
  const defaultIncludesCommit = info.defaultStages.some(isCommitStage);

  for (const repo of info.repos) {
    for (const hook of repo.hooks) {
      if (hook.stages.length > 0) {
        if (hook.stages.some(isCommitStage)) {
          explicit.push(hook.id);
        } else if (
          hook.stages.every((stage) => stage.toLowerCase() === 'manual')
        ) {
          manualOnly.push(hook.id);
        } else {
          otherStages.push(
            `${hook.id} (${joinSpoken(hook.stages, language)})`,
          );
        }
      } else if (info.defaultStages.length > 0) {
        (defaultIncludesCommit ? viaDefaultStages : defaultedAway).push(
          hook.id,
        );
      } else {
        viaPrecommitDefault.push(hook.id);
      }
    }
  }

  const running =
    explicit.length + viaDefaultStages.length + viaPrecommitDefault.length;
  const sentences: string[] = [];
  sentences.push(
    hi
      ? `Commit पर ${running} hooks चलते हैं।`
      : `${running} ${running === 1 ? 'hook runs' : 'hooks run'} on commit.`,
  );
  if (explicit.length > 0) {
    sentences.push(
      hi
        ? `जिनके stages में commit लिखा है: ${cappedList(explicit, PRECOMMIT_HOOK_CAP, language)}।`
        : `With commit in their stages: ${cappedList(explicit, PRECOMMIT_HOOK_CAP, language)}.`,
    );
  }
  if (viaDefaultStages.length > 0) {
    sentences.push(
      hi
        ? `जिनके अपने stages नहीं हैं, इसलिए default_stages (${joinSpoken(info.defaultStages, language)}) लागू होता है, जिसमें commit है: ${cappedList(viaDefaultStages, PRECOMMIT_HOOK_CAP, language)}।`
        : `With no stages of their own, so default_stages (${joinSpoken(info.defaultStages, language)}) applies and includes commit: ${cappedList(viaDefaultStages, PRECOMMIT_HOOK_CAP, language)}.`,
    );
  }
  if (viaPrecommitDefault.length > 0) {
    sentences.push(
      hi
        ? `जिनके अपने stages नहीं हैं और कोई default_stages भी नहीं है, इसलिए pre-commit का default लागू होता है, जिसमें commit शामिल है: ${cappedList(viaPrecommitDefault, PRECOMMIT_HOOK_CAP, language)}।`
        : `With no stages of their own and no default_stages set, so pre-commit's default stages apply, which include commit: ${cappedList(viaPrecommitDefault, PRECOMMIT_HOOK_CAP, language)}.`,
    );
  }
  if (manualOnly.length > 0) {
    sentences.push(
      hi
        ? `Manual-only hooks, जो अपने आप commit पर नहीं चलते: ${cappedList(manualOnly, PRECOMMIT_HOOK_CAP, language)}।`
        : `Manual-only hooks, which do not run on commit by themselves: ${cappedList(manualOnly, PRECOMMIT_HOOK_CAP, language)}.`,
    );
  }
  if (otherStages.length > 0) {
    sentences.push(
      hi
        ? `सिर्फ़ दूसरे stages पर: ${cappedList(otherStages, PRECOMMIT_HOOK_CAP, language)}।`
        : `Only on other stages: ${cappedList(otherStages, PRECOMMIT_HOOK_CAP, language)}.`,
    );
  }
  if (defaultedAway.length > 0) {
    sentences.push(
      hi
        ? `जिनके अपने stages नहीं हैं और default_stages (${joinSpoken(info.defaultStages, language)}) में commit नहीं है, इसलिए वे commit पर नहीं चलते: ${cappedList(defaultedAway, PRECOMMIT_HOOK_CAP, language)}।`
        : `With no stages of their own and default_stages (${joinSpoken(info.defaultStages, language)}) does not include commit, so they do not run on commit: ${cappedList(defaultedAway, PRECOMMIT_HOOK_CAP, language)}.`,
    );
  }
  const skippedRunning = info.ciSkip.filter((id) =>
    [...explicit, ...viaDefaultStages, ...viaPrecommitDefault].includes(id),
  );
  if (skippedRunning.length > 0) {
    sentences.push(
      hi
        ? `ध्यान दें: ${cappedList(skippedRunning, PRECOMMIT_NAME_CAP, language)} ci में skip हैं, लेकिन वह सिर्फ़ pre-commit.ci को रोकता है, आपके local commit को नहीं।`
        : `Note: ${cappedList(skippedRunning, PRECOMMIT_NAME_CAP, language)} ${skippedRunning.length === 1 ? 'is' : 'are'} skipped in ci, but that only stops pre-commit.ci, not your local commit.`,
    );
  }
  sentences.push(...problemSentences(info, language));
  sentences.push(readOnlyTail(language));
  return sentences.join(' ');
}

export function formatPrecommitNoFile(
  openName: string | undefined,
  language: PrecommitLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `${openName} के पास या workspace root तक कोई .pre-commit-config.yaml नहीं मिली, इसलिए pre-commit config नहीं पढ़ सकता। मैंने कोई hook install या run नहीं किया।`
      : 'कोई .pre-commit-config.yaml नहीं मिली, इसलिए pre-commit config नहीं पढ़ सकता। पहले workspace खोलिए। मैंने कोई hook install या run नहीं किया।';
  }
  return openName
    ? `I could not find a .pre-commit-config.yaml beside ${openName} or walking up to the workspace root, so I cannot read the pre-commit config. I did not install or run any hooks.`
    : 'I could not find a .pre-commit-config.yaml, so I cannot read the pre-commit config. Open a workspace first. I did not install or run any hooks.';
}

export function formatPrecommitTooLarge(
  fileName: string,
  language: PrecommitLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ा है, इसलिए मैं उसे आधा नहीं पढ़ूँगा। मैंने कोई hook install या run नहीं किया।`
    : `${fileName} is over one megabyte, so I will not half-read it. I did not install or run any hooks.`;
}
