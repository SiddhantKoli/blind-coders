/**
 * Spoken help — pure TypeScript, no VS Code dependency.
 *
 * There are 398 palette commands and over a hundred voice phrases; a
 * There are 399 palette commands and over a hundred voice phrases; a
 * There are 397 palette commands and over a hundred voice phrases; a
 * blind user cannot scan a menu to discover them, so "help" must work
 * by voice and must not dump everything at once. The overview names
 * the topics only (one short utterance); "help with git" then speaks
 * that topic's example phrases. Every example below is a phrase the
 * parser really understands — help.test.ts runs each one through
 * parseVoiceCommand, so help can never advertise a dead phrase.
 */

export interface HelpTopic {
  id: string;
  /** Spoken topic name, e.g. "reading code". */
  label: string;
  /** Words a user might say after "help with …". */
  aliases: string[];
  /** Example phrases, verbatim as the user would say them. */
  examples: string[];
}

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'reading',
    label: 'reading code',
    aliases: [
      'reading',
      'read',
      'readback',
      'listening to code',
      'hover',
      'definition',
      'references',
      'peek',
      'type',
      'json',
      'yaml',
      'keys',
      'key',
      'paragraph',
      'paragraphs',
      'sentence',
      'sentences',
      'document',
      'csv',
      'tsv',
      'table',
      'tables',
      'rows',
      'row',
      'columns',
      'column',
      // Complexity reader aliases (aliases only, no new
      // topic label and no example, so the overview stays
      // 492/500 and this topic's spoken help is unchanged).
      'complexity',
      'complex functions',
      'cyclomatic',
      // Public API surface aliases (aliases only, no new
      // topic label and no example, so the overview stays
      // 492/500 and this topic's spoken help is unchanged).
      'exports',
      'export',
      'public api',
      'api surface',
      'module exports',
      'default export',
      'exported functions',
    ],
    examples: [
      'where am i',
      'read this line',
      'read this paragraph',
      'next sentence',
      'how many paragraphs in this document',
      'what type is this',
      'go to definition',
      'peek definition',
      'find references',
      'read selection',
      'what is selected',
      'spell this word',
      'read file',
      'read problems',
      'next error',
      'read the terminal',
      'what keys are here',
      'go to key scripts',
      'how many rows and columns',
      'read this row',
      'read column age',
    ],
  },
  {
    id: 'errors',
    label: 'errors and problems',
    // Error-memory aliases only, no example: the overview
    // is 492/500 chars, so no new topic label, and this
    // topic's spoken help stays unchanged.
    aliases: [
      'errors',
      'error',
      'problems',
      'diagnostics',
      'error memory',
      'remembered errors',
      'recurring errors',
    ],
    examples: [
      'list errors',
      'list errors in the workspace',
      'next error',
      'previous error',
      'first error',
      'last error',
      'explain this error',
      'explain this error with ai',
    ],
  },
  {
    id: 'editing',
    label: 'editing and moving around',
    aliases: [
      'editing',
      'edit',
      'moving',
      'navigation',
      'writing code',
      'selection',
      'selecting',
      'select',
      'line editing',
      'brackets',
      'bracket',
      'matching bracket',
      'parentheses',
      'braces',
      'quotes',
      'expand selection',
      'shrink selection',
      'structural selection',
    ],
    examples: [
      'open file auth',
      'go to line 42',
      "what's in this file",
      'list functions',
      'list classes',
      'go to function login',
      'next function',
      'previous function',
      'save',
      'select this line',
      'select this function',
      'select this block',
      'expand selection',
      'delete this line',
      'duplicate this line',
      'move this line up',
      'toggle comment',
      'indent this line',
      'outdent this line',
      'dictate hello',
      'undo',
      'redo',
    ],
  },
  {
    id: 'folding',
    label: 'folding',
    aliases: ['folding', 'fold', 'unfold', 'collapse', 'expand', 'folded'],
    examples: [
      'fold this function',
      'unfold this function',
      'fold this block',
      'fold function login',
      'fold all',
      'unfold all',
      'toggle fold',
      'what is folded',
    ],
  },
  {
    id: 'dictation',
    label: 'dictation',
    aliases: ['dictation', 'dictate', 'code speak', 'spelling', 'camel case'],
    examples: [
      'dictate hello comma world period',
      'camel case user name',
      'snake case user name',
      'dictate spell a u t h',
      'spell mode on',
      'spell mode off',
    ],
  },
  {
    id: 'search',
    label: 'finding and replacing text',
    aliases: ['search', 'find', 'finding', 'replace', 'replacing', 'matches', 'regex', 'regular expressions'],
    examples: [
      'find login in this file',
      'find all login in the workspace',
      'search the project for login',
      'go to search result 3',
      'next search result',
      'next match',
      'previous match',
      'how many matches for login',
      'replace token with auth token',
      'confirm replace',
      'cancel replace',
      'explain this regex',
      'test this regex against abc123',
    ],
  },
  {
    id: 'refactor',
    label: 'refactoring',
    aliases: [
      'refactor',
      'refactoring',
      'quick fixes',
      'quick fix',
      'format',
      'formatting',
      'imports',
      'rename',
    ],
    examples: [
      'rename this to sign in',
      'format document',
      'format selection',
      'organize imports',
      'list imports',
      'go to import react',
      'any unused imports',
      'list quick fixes',
      'apply quick fix 1',
      'confirm quick fix',
    ],
  },
  {
    id: 'files',
    label: 'files and folders',
    // Env-usage aliases only (no example, no new label, so
    // the overview stays 492/500 and this topic's spoken
    // help is unchanged; aliases stay unique).
    aliases: ['files', 'file', 'folders', 'folder', 'file explorer', 'recent files', 'compare', 'comparing', 'diff', 'difference', 'differences', 'env', 'environment', 'env file', 'env keys', 'secrets', 'links', 'broken links', 'markdown links', 'markdown', 'env usage', 'environment variables', 'env vars used', 'documented env vars', 'unused env vars', 'example file'],
    examples: [
      'list files',
      'list files in src',
      'list folders',
      'recent files',
      'open file auth',
      'create file notes.md',
      'rename this file to login',
      'delete this file',
      'compare this file with clipboard',
      'compare with auth',
      'next difference',
      'list env keys',
      'compare env with env example',
      'check links in this file',
      'next broken link',
    ],
  },
  {
    id: 'bookmarks',
    label: 'bookmarks and clipboard',
    aliases: ['bookmarks', 'bookmark', 'clipboard', 'copy', 'paste'],
    examples: [
      'bookmark this line named login',
      'go to bookmark login',
      'list bookmarks',
      'copy this line',
      'read clipboard',
      'paste clipboard',
    ],
  },
  {
    id: 'notes',
    label: 'notes',
    aliases: ['notes', 'note', 'journal'],
    examples: [
      'add note check the token expiry',
      'list notes',
      'notes for this file',
      'notes on this line',
      'read note 3',
      'read latest note',
      'read note about login',
      'delete note 3',
    ],
  },
  {
    id: 'running',
    label: 'running and testing',
    // No 'building' alias here: it is the building-apps topic's id,
    // and this topic comes first, so it shadowed that topic entirely
    // ("help with building" spoke running/testing). The build phrase
    // itself stays in the examples below.
    // Test-results triage aliases only (no example: the help
    // overview is 492/500 chars, so no new topic label, and
    // this topic's spoken help stays unchanged).
    // Test-gap aliases only, same reason: no new label, no
    // example, overview stays 492/500.
    // Test-names outline aliases only, same reason.
    aliases: ['running', 'run', 'testing', 'tests', 'tasks', 'task', 'coverage', 'test gaps', 'untested files', 'orphan tests', 'files with no tests', 'test results file', 'results file', 'junit', 'slowest tests', 'test names', 'test outline', 'tests in this file', 'skipped tests', 'focused tests', 'makefile', 'make', 'targets', 'cmake', 'cmakelists', 'gradle', 'android build', 'bazel', 'starlark', 'sbt', 'scala build'],
    examples: [
      'run tests',
      'run tests in this file',
      'run the test named login rejects a bad password',
      'rerun the failed tests',
      'test summary history',
      'which tests failed',
      'build',
      'list tasks',
      'run task lint',
      'run the dev script',
      'stop task',
      'test this function',
      'generate tests for this function',
      'what is the test coverage',
      'coverage of this file',
      'which files have no coverage',
      'explain this makefile',
    ],
  },
  {
    id: 'terminal',
    label: 'the terminal',
    aliases: ['terminal', 'terminals', 'command line', 'shell'],
    examples: [
      'open terminal',
      'run command npm test',
      'list terminals',
      'read last terminal output',
      'read the terminal',
      'kill terminal',
    ],
  },
  {
    id: 'git',
    label: 'git and GitHub',
    aliases: ['git', 'github', 'pull requests', 'commits', 'blame', 'stash', 'stashes', 'workflow', 'workflows', 'github actions', 'actions', 'ci', 'gitignore', 'ignore', 'ignored', 'tracked secrets', 'gitattributes', 'attributes', 'git lfs', 'lfs', 'codeowners', 'owners', 'ownership', 'issue template', 'issue templates', 'pull request template', 'bug report', 'gitlab', 'gitlab ci', 'pipeline', 'azure', 'azure pipelines', 'azure devops', 'jenkins', 'jenkinsfile', 'pre-commit', 'precommit', 'pre commit', 'hooks', 'circleci', 'circle ci', 'diff risk', 'risk review', 'safe to commit', 'risky changes', 'draft release notes', 'release notes draft', 'breaking changes', 'since last release', 'hot files', 'hot folders', 'file churn', 'churn', 'co-change', 'files change together'],
    examples: ['what changed', 'detailed git status', 'diff summary', 'last commits', 'who wrote this line', 'who wrote this function', 'list branches', 'list stashes', 'how many stashes', 'what is in stash 0', 'create a pull request', 'explain this workflow', 'what jobs are in this workflow', 'when does this workflow run', 'is this file ignored', 'what does gitignore cover', 'is anything secret tracked', 'who owns this file'],
  },
  {
    id: 'debugging',
    label: 'debugging',
    aliases: ['debugging', 'debug', 'breakpoints'],
    examples: [
      'start debugging',
      'set breakpoint on line 12',
      'list breakpoints',
      'step over',
      'continue',
      'pause debugging',
      'call stack',
      'list variables',
      'watch count',
      'read my watch list',
    ],
  },
  {
    id: 'ai',
    label: 'AI explanations',
    aliases: ['ai', 'explain', 'explanations', 'gemini', 'muse', 'codebase'],
    examples: [
      'explain this function',
      'explain with muse',
      'explain the selection',
      'simplify the selection',
      'add error handling',
      'preview tests for this function',
      'confirm preview',
      'cancel preview',
      'ask the codebase where is login',
      'walk me through this repo',
      'what does this file do',
      'where is this used',
    ],
  },
  {
    id: 'building',
    label: 'building apps',
    aliases: ['building', 'apps', 'app builder', 'scaffolding'],
    examples: ['build me a login page', 'what did you just build'],
  },
  {
    id: 'access',
    label: 'display, braille and sound',
    aliases: [
      'access',
      'accessibility',
      'display',
      'braille',
      'sound',
      'sonify',
      'colour',
      'color',
      'colours',
      'colors',
      'contrast',
      'rang',
      'convert',
      'converter',
      'numbers',
      'number',
      'hex',
      'binary',
      'units',
      'timestamp',
      'bytes',
      'a11y',
      'audit',
      'landmarks',
      'headings',
      'shortcuts',
      'shortcut',
      'keyboard',
      'keybindings',
      // Keybinding conflict aliases only, no example: the
      // overview is 492/500 chars, so no new topic label,
      // and this topic's spoken help stays unchanged.
      'keybinding conflicts',
      'shortcut conflicts',
      'conflicting shortcuts',
      'bound to a key',
      'token',
      'tokens',
      'jwt',
      'hash',
      'uuid',
      'base64',
      'url',
    ],
    examples: [
      'make the text bigger',
      'show braille',
      'sonify this file',
      'what colour is this',
      'what is this token',
      'list colours in this file',
      'what is this number in hex',
      'convert 90 minutes to hours',
      'what is this timestamp',
      'check accessibility of this file',
      'next accessibility issue',
      'list headings and landmarks in this page',
      'what is the shortcut for save',
      'list shortcuts for editing',
    ],
  },
  {
    id: 'packages',
    label: 'packages and scripts',
    aliases: [
      'packages',
      'package',
      'dependencies',
      'scripts',
      'install',
      'outdated',
      'npm',
      'cron',
      'crontab',
      'schedule',
      'sql',
      'query',
      'queries',
      'database',
      'docker',
      'dockerfile',
      'base image',
      'license',
      'licenses',
      'licence',
      'version',
      'semver',
      'range',
      'ranges',
      'go module',
      'golang',
      'cargo',
      'cargo file',
      'rust',
      'manifest',
      'manifests',
      'python',
      'pyproject',
      'requirements',
      'tsconfig',
      'jsconfig',
      'typescript',
      'strict',
      'strict mode',
      // Terraform reader aliases (no example: this topic is at
      // 479 of 500 spoken chars; aliases are not spoken).
      'terraform',
      'infrastructure',
      'resources',
      // Runtime version reader aliases (aliases only, same cap).
      'node version',
      'runtime',
      'nvmrc',
      'tool versions',
      'volta',
      'engines',
      // Kubernetes reader aliases (same: no example, aliases
      // only; 'manifest'/'manifests' above already route here).
      'kubernetes',
      'k8s',
      'kubectl',
      // Ansible reader aliases (same: no example, aliases only).
      'ansible',
      'playbook',
      'roles',
      // Helm reader aliases (same: no example, aliases only).
      'helm',
      'chart',
      'values',
      // Nix flake/shell reader aliases (same: no example,
      // aliases only; this topic stays at 479 spoken chars).
      'nix',
      'flake',
      'nixos',
      // Vagrantfile reader aliases (same: no example, aliases
      // only; this topic stays at 479 spoken chars).
      'vagrant',
      'vagrantfile',
      // Deno config reader aliases (same: no example, aliases
      // only; this topic stays at 479 spoken chars).
      'deno',
      'import map',
      // dbt project reader aliases (same: no example, aliases
      // only; this topic stays at 479 spoken chars).
      'dbt',
      'data build tool',
      // Conan + vcpkg reader aliases (same: no example,
      // aliases only; this topic stays at 479 spoken chars).
      'conan',
      'vcpkg',
      // Maven pom.xml reader aliases (same: no example,
      // aliases only; this topic stays at 479 spoken chars).
      'maven',
      'pom',
      // Airflow DAG reader aliases (same: no example,
      // aliases only; this topic stays at 479 spoken chars).
      'airflow',
      'dag',
      // Pulumi project reader aliases (same: no example,
      // aliases only; this topic stays at 479 spoken chars).
      'pulumi',
      'stacks',
      // Packer template reader aliases (same: no example,
      // aliases only; this topic stays at 479 spoken chars).
      'packer',
      'image template',
      // Kustomize reader aliases (same: no example, aliases
      // only; this topic stays at 479 spoken chars).
      'kustomize',
      'kustomization',
      'overlay',
      // Skaffold reader aliases (same: no example, aliases
      // only; this topic stays at 479 spoken chars).
      'skaffold',
      'skaffold config',
      // Tiltfile reader aliases (same: no example, aliases
      // only; this topic stays at 479 spoken chars).
      'tilt',
      'tiltfile',
      // Dagger module reader aliases (same: no example,
      // aliases only; this topic stays at 479 spoken chars).
      'dagger',
      'dagger module',
      // Lockfile health reader aliases (same: no example,
      // aliases only; overview stays 492/500).
      'lockfile',
      'lockfiles',
      'dependency health',
      'duplicate packages',
      'install scripts',
    ],
    examples: [
      'list dependencies',
      'list scripts',
      'install package lodash',
      'explain this version range',
      'explain this tsconfig',
      'explain this cron',
      'when does this cron run next',
      'explain this query',
      'is this query destructive',
      'explain this dockerfile',
      'check this dockerfile',
      'explain this license',
      'explain this go module',
      'explain this cargo file',
      'explain this pyproject',
      'list python dependencies',
    ],
  },
  {
    id: 'settings',
    label: 'settings by voice',
    aliases: [
      'settings',
      'setting',
      'verbosity',
      'speech rate',
      'theme',
      'language',
      'font size',
      'indentation',
      'editorconfig',
      'indent',
      'formatting rules',
      'line endings',
      'file info',
      'file format',
    ],
    examples: [
      'read my settings',
      'be brief',
      'verbosity normal',
      'speak faster',
      'speak slower',
      'set speech rate to 200',
      'dark theme',
      'light theme',
      'turn on high contrast',
      'set font size to 18',
      'set language to hindi',
      'set language to english',
      'file info',
      'what indentation does this file use',
      'what line endings',
      'convert indentation to spaces',
      'trim trailing whitespace',
      'what formatting rules apply to this file',
    ],
  },
  {
    id: 'comments',
    label: 'comments and TODOs',
    aliases: ['comments', 'comment', 'todos', 'todo', 'docstring', 'docstrings', 'documentation'],
    examples: [
      'add a comment above this line saying fix this later',
      'add a todo fix the token check',
      'list todos',
      'list todos in the workspace',
      'add a docstring for this function',
    ],
  },
  {
    id: 'tabs',
    label: 'tabs and splits',
    aliases: ['tabs', 'tab', 'windows', 'window', 'split', 'editor groups', 'open files'],
    examples: [
      'list open tabs',
      'what files are open',
      'switch to tab 2',
      'switch to the auth tab',
      'next tab',
      'previous tab',
      'close tab',
      'close tab 2',
      'split editor',
      'split editor down',
      'focus the other editor group',
    ],
  },
  {
    id: 'voice',
    label: 'voice and your own commands',
    // Intent-repair aliases only (no example, so this topic's
    // spoken length is unchanged; aliases stay unique).
    // Where-was-I briefing aliases only (no example, no new
    // label, so the overview stays 492/500 and this topic's
    // spoken length is unchanged; aliases stay unique).
    // What's-new aliases only (no example, no new label, so
    // the overview stays 492/500 and this topic's spoken
    // length is unchanged; aliases stay unique).
    aliases: ['voice', 'custom commands', 'macros', 'translation', 'offline', 'command repair', 'misheard', 'mishearings', 'where was i', 'catch me up', 'reorientation', 'briefing', 'needs attention', 'open right now', 'whats new', 'new features', 'new commands', 'surprise command', 'discoverability'],
    examples: [
      'teach me a command',
      'what are my commands',
      'translate to hindi',
      'clone my voice',
      'what works offline',
      'what did i do',
      'undo history',
      'repeat that',
      'export my settings',
      'stop speaking',
      'stop listening',
    ],
  },
  {
    id: 'snippets',
    label: 'snippets',
    aliases: ['snippet', 'templates', 'template', 'inserting code'],
    examples: [
      'list snippets',
      'insert a function called login',
      'insert a class',
      'insert an if statement',
      'insert an if else statement',
      'insert a for loop',
      'insert a try catch',
    ],
  },
  {
    // The changelog reader lives here, not under files: it
    // summarizes what changed in a release, and this topic had
    // room for its example phrases. 'versions' moved here from
    // packages (aliases stay unique across topics); 'version'
    // still reaches the semver phrases under packages.
    id: 'summary',
    label: 'summary',
    aliases: [
      'summary',
      'project',
      'workspace',
      'overview',
      'stats',
      'statistics',
      'changelog',
      'changes',
      'release notes',
      'versions',
      // Listening-budget summariser aliases (aliases only, no
      // new topic label and no example, so the overview and
      // this topic stay under the 500-char cap).
      'listening budget',
      'timed summary',
      'brief summary',
      'listening time',
      // Workflow planner aliases (aliases only, no example:
      // the overview is 492/500 chars, so no new topic label,
      // and this topic's spoken help stays unchanged;
      // 'workflow'/'workflows' already belong to git).
      'workflow planner',
      'planner',
    ],
    examples: [
      'project summary',
      'summarize this workspace',
      'tell me about this project',
      'how many lines of code',
      'walk me through this repo',
      'read the changelog',
      'what changed in the latest version',
      'list versions in the changelog',
    ],
  },
  {
    id: 'multi-cursor',
    label: 'multiple cursors',
    aliases: ['multi cursor', 'multiple cursors', 'cursors', 'cursor'],
    examples: [
      'add cursor above',
      'add cursor below',
      'select all occurrences',
      'how many cursors',
      'collapse cursors',
    ],
  },
  {
    id: 'tutorial',
    label: 'guided tutorial',
    aliases: ['tutorial', 'lessons', 'lesson', 'learning', 'learn'],
    examples: [
      'start tutorial',
      'next lesson',
      'previous lesson',
      'repeat lesson',
      'tutorial practice',
      'tutorial progress',
      'restart tutorial',
    ],
  },
];

/** Resolve what the user said after "help with …" to a topic, if any. */
export function resolveHelpTopic(raw: string | undefined): HelpTopic | undefined {
  const wanted = (raw ?? '').trim().toLowerCase().replace(/[?.!]+$/, '');
  if (!wanted) {
    return undefined;
  }
  return HELP_TOPICS.find(
    (topic) => topic.id === wanted || topic.aliases.includes(wanted),
  );
}

/**
 * The spoken help text. With no topic: the topic list only, so the
 * user picks one instead of sitting through every phrase. With a
 * topic: its example phrases. An unknown topic says so and re-lists
 * the topics, rather than failing silently. Every return value stays
 * well under one TTS utterance (see spoken.ts).
 */
export function formatHelp(rawTopic?: string): string {
  const topicList = HELP_TOPICS.map((topic) => topic.label).join(', ');
  if (rawTopic?.trim()) {
    const topic = resolveHelpTopic(rawTopic);
    if (!topic) {
      // Re-list by sayable id, not label: the label list plus the
      // echoed topic pushed this past the 500-char utterance cap
      // (519 chars for "cooking", unbounded for a long topic), and
      // ids are what the user actually says after "help with".
      const said = rawTopic.trim();
      const echo = said.length > 40 ? `${said.slice(0, 40)}…` : said;
      const ids = HELP_TOPICS.map((t) => t.id).join(', ');
      return `I don't have help on "${echo}". Say help with git, or help with one of: ${ids}.`;
    }
    const examples = topic.examples.map((example) => `"${example}"`).join(', ');
    return `Help with ${topic.label}. Try saying: ${examples}. Say help for the other topics.`;
  }
  // Dictation, summary, multi-cursor and folding topics pushed this past
  // the one-utterance cap (help.test.ts: under 500 chars), so the
  // tail stays terse.
  return `I can help with: ${topicList}. Say help with git.`;
}
