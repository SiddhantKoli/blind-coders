/**
 * CMake reader — pure TypeScript, no VS Code dependency.
 * Parses a CMakeLists.txt statically and speaks its shape:
 * the minimum CMake version, the project (name, version,
 * languages), executable and library targets with source
 * counts, find_package calls, options with defaults, the
 * C++ standard when set, subdirectories, install rules
 * counted, whether testing is enabled, set() variables
 * named, and unknown commands counted by name.
 *
 * Read-only by construction: nothing here configures or
 * builds, evaluates variables, or runs generator
 * expressions — a generator expression is spoken as the
 * words "generator expression", never raw. Secret-looking
 * variable and option values (KEY / TOKEN / SECRET /
 * PASSWORD and friends) are never spoken, names only.
 * Commands inside function()/macro() definitions are not
 * interpreted (they do not run unless called); unbalanced
 * parentheses or unterminated quotes/brackets are warned
 * about by line, never half-read silently.
 */

import { isSecretVariableName } from './makefilePure';

export type CMakeLanguage = 'en' | 'hi';

export const CMAKE_TARGET_CAP = 8;
export const CMAKE_LIST_CAP = 12;
export const CMAKE_SUBDIR_CAP = 8;

export interface CMakeCommand {
  /** Lower-cased command name (CMake names are case-insensitive). */
  name: string;
  args: string[];
  line: number;
}

export interface CMakeTarget {
  name: string;
  /** 'executable', 'library', 'custom' or 'alias'. */
  kind: string;
  /** Library type (STATIC/SHARED/…) when declared. */
  libraryType?: string;
  imported: boolean;
  sourceCount: number;
  line: number;
}

export interface CMakePackage {
  name: string;
  version?: string;
  required: boolean;
  components: string[];
}

export interface CMakeOption {
  name: string;
  defaultValue?: string;
  secret: boolean;
}

export interface CMakeVariable {
  name: string;
  /** Joined values; spoken only when the name is not secret-looking. */
  value: string;
  secret: boolean;
  cache: boolean;
}

export interface CMakeLinkItem {
  visibility: string;
  items: string[];
}

export interface CMakeInfo {
  minimumVersion?: string;
  projectName?: string;
  projectVersion?: string;
  languages: string[];
  targets: CMakeTarget[];
  packages: CMakePackage[];
  options: CMakeOption[];
  variables: CMakeVariable[];
  subdirectories: string[];
  installCount: number;
  installKinds: string[];
  testingEnabled: boolean;
  testCount: number;
  cxxStandard?: string;
  cStandard?: string;
  /** target name -> grouped link items / include directories. */
  links: Map<string, CMakeLinkItem[]>;
  includes: Map<string, CMakeLinkItem[]>;
  /** Unknown command name -> count, first-seen order. */
  unknown: Map<string, number>;
  /** Line numbers that did not parse cleanly. */
  malformed: number[];
}

/** A subdirectory CMakeLists read one level deep by the handler. */
export interface CMakeSubdir {
  dir: string;
  text?: string;
  /** 'missing' when no CMakeLists.txt was there, 'tooLarge' over 1 MB. */
  problem?: 'missing' | 'tooLarge';
}

export function isCMakeListsName(name: string): boolean {
  return name.toLowerCase() === 'cmakelists.txt';
}

/**
 * Scan CMake source into commands. Handles line comments,
 * bracket comments (#[[ … ]] and #[=[ … ]=]), quoted
 * arguments with escapes, bracket arguments, nested
 * parentheses, and ${…} / $<…> groups kept inside one
 * argument. Anything unbalanced lands in `malformed` by
 * line number instead of being guessed at.
 */
export function scanCMake(text: string): {
  commands: CMakeCommand[];
  malformed: number[];
} {
  const commands: CMakeCommand[] = [];
  const malformed: number[] = [];
  let i = 0;
  let line = 1;

  const peek = (offset = 0): string => text[i + offset] ?? '';
  const advance = (count = 1): void => {
    for (let n = 0; n < count && i < text.length; n++) {
      if (text[i] === '\n') {
        line += 1;
      }
      i += 1;
    }
  };

  /** Bracket open at i: '[', then '='* , then '['. Returns '=' count or -1. */
  const bracketOpen = (at: number): number => {
    if (text[at] !== '[') {
      return -1;
    }
    let equals = 0;
    while (text[at + 1 + equals] === '=') {
      equals += 1;
    }
    return text[at + 1 + equals] === '[' ? equals : -1;
  };

  /** Consume a bracket argument/comment body; i is at the first '['. */
  const consumeBracket = (equals: number): string | undefined => {
    const startLine = line;
    advance(equals + 2);
    const close = `]${'='.repeat(equals)}]`;
    const end = text.indexOf(close, i);
    if (end === -1) {
      malformed.push(startLine);
      advance(text.length - i);
      return undefined;
    }
    const body = text.slice(i, end);
    advance(end - i + close.length);
    return body;
  };

  /** Skip whitespace and comments between tokens. False at EOF. */
  const skipSpaceAndComments = (): boolean => {
    for (;;) {
      while (i < text.length && /\s/.test(peek())) {
        advance();
      }
      if (peek() !== '#') {
        return i < text.length;
      }
      const equals = bracketOpen(i + 1);
      if (equals >= 0) {
        advance(); // '#'
        if (consumeBracket(equals) === undefined) {
          return false;
        }
      } else {
        while (i < text.length && peek() !== '\n') {
          advance();
        }
      }
    }
  };

  /** One argument inside a command's parentheses. */
  const readArgument = (): string | undefined => {
    const startLine = line;
    if (peek() === '"') {
      advance();
      let value = '';
      while (i < text.length && peek() !== '"') {
        if (peek() === '\\' && i + 1 < text.length) {
          const escaped = peek(1);
          value += escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped;
          advance(2);
        } else {
          value += peek();
          advance();
        }
      }
      if (i >= text.length) {
        malformed.push(startLine);
        return undefined;
      }
      advance(); // closing quote
      return value;
    }
    const equals = bracketOpen(i);
    if (equals >= 0) {
      return consumeBracket(equals);
    }
    // Unquoted argument: ends at whitespace, a parenthesis or a
    // comment start, but ${…} and $<…> groups stay whole even
    // when they contain spaces.
    let value = '';
    let groupDepth = 0;
    while (i < text.length) {
      const ch = peek();
      if (groupDepth === 0 && (/[\s()#]/.test(ch))) {
        break;
      }
      if (
        (ch === '$' && (peek(1) === '{' || peek(1) === '<')) ||
        (groupDepth > 0 && (ch === '{' || ch === '<'))
      ) {
        groupDepth += 1;
        value += ch + peek(1);
        advance(2);
        continue;
      }
      if (groupDepth > 0 && (ch === '}' || ch === '>')) {
        groupDepth -= 1;
      }
      value += ch;
      advance();
    }
    if (groupDepth > 0) {
      malformed.push(startLine);
    }
    return value;
  };

  while (skipSpaceAndComments()) {
    const startLine = line;
    const nameMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i));
    if (!nameMatch) {
      // Stray character (e.g. an unmatched ')'): warn, move on.
      malformed.push(startLine);
      advance();
      continue;
    }
    const name = nameMatch[0].toLowerCase();
    advance(nameMatch[0].length);
    if (!skipSpaceAndComments() || peek() !== '(') {
      malformed.push(startLine);
      continue;
    }
    advance(); // '('
    const args: string[] = [];
    let depth = 1;
    let closed = false;
    while (skipSpaceAndComments()) {
      const ch = peek();
      if (ch === ')') {
        advance();
        depth -= 1;
        if (depth === 0) {
          closed = true;
          break;
        }
        args.push(')');
        continue;
      }
      if (ch === '(') {
        advance();
        depth += 1;
        args.push('(');
        continue;
      }
      const arg = readArgument();
      if (arg === undefined) {
        break;
      }
      if (arg !== '') {
        args.push(arg);
      }
    }
    if (!closed) {
      malformed.push(startLine);
    }
    commands.push({ name, args, line: startLine });
  }
  return { commands, malformed };
}

/** Commands understood or at least recognized; the rest are "unknown". */
const KNOWN_COMMANDS = new Set([
  'cmake_minimum_required', 'cmake_policy', 'project', 'add_executable',
  'add_library', 'add_custom_target', 'add_custom_command',
  'add_subdirectory', 'add_test', 'add_definitions',
  'add_compile_definitions', 'add_compile_options', 'add_link_options',
  'add_dependencies', 'find_package', 'find_library', 'find_path',
  'find_file', 'find_program', 'option', 'set', 'unset', 'list',
  'string', 'math', 'file', 'install', 'enable_testing', 'include',
  'include_directories', 'link_directories', 'link_libraries',
  'target_link_libraries', 'target_include_directories',
  'target_compile_definitions', 'target_compile_options',
  'target_compile_features', 'target_sources', 'target_precompile_headers',
  'set_target_properties', 'set_property', 'get_property',
  'get_target_property', 'if', 'elseif', 'else', 'endif', 'foreach',
  'endforeach', 'while', 'endwhile', 'function', 'endfunction', 'macro',
  'endmacro', 'return', 'break', 'continue', 'message', 'mark_as_advanced',
  'configure_file', 'execute_process', 'separate_arguments',
  'cmake_parse_arguments', 'fetchcontent_declare',
  'fetchcontent_makeavailable', 'fetchcontent_getproperties',
  'add_subdirectory', 'aux_source_directory', 'export', 'enable_language',
  'check_language', 'try_compile', 'try_run', 'site_name',
  'define_property', 'variable_watch', 'load_cache', 'build_command',
  'create_test_sourcelist', 'fltk_wrap_ui', 'qt_wrap_cpp', 'qt_wrap_ui',
  'add_custom_command', 'source_group', 'cmake_host_system_information',
  'cmake_language', 'block', 'endblock',
]);

const LIBRARY_TYPES = new Set([
  'STATIC', 'SHARED', 'MODULE', 'OBJECT', 'INTERFACE', 'UNKNOWN',
]);
const TARGET_FLAGS = new Set([
  'WIN32', 'MACOSX_BUNDLE', 'EXCLUDE_FROM_ALL', 'IMPORTED', 'GLOBAL',
  'ALIAS', 'SYSTEM',
]);
const VISIBILITIES = new Set(['PUBLIC', 'PRIVATE', 'INTERFACE']);

/** Speakable form of one argument: never a raw generator expression. */
export function speakableArg(arg: string): string {
  if (arg.includes('$<')) {
    return 'generator expression';
  }
  const spoken = arg.replace(/\$\{([^}]*)\}/g, 'variable $1');
  return spoken.length > 60 ? `${spoken.slice(0, 60)}…` : spoken;
}

function groupedItems(args: string[]): CMakeLinkItem[] {
  const groups: CMakeLinkItem[] = [];
  let current: CMakeLinkItem = { visibility: '', items: [] };
  for (const arg of args) {
    if (VISIBILITIES.has(arg.toUpperCase())) {
      if (current.items.length > 0) {
        groups.push(current);
      }
      current = { visibility: arg.toLowerCase(), items: [] };
    } else if (arg !== '(' && arg !== ')') {
      current.items.push(speakableArg(arg));
    }
  }
  if (current.items.length > 0) {
    groups.push(current);
  }
  return groups;
}

export function parseCMake(text: string): CMakeInfo {
  const { commands, malformed } = scanCMake(text);
  const info: CMakeInfo = {
    languages: [],
    targets: [],
    packages: [],
    options: [],
    variables: [],
    subdirectories: [],
    installCount: 0,
    installKinds: [],
    testingEnabled: false,
    testCount: 0,
    links: new Map(),
    includes: new Map(),
    unknown: new Map(),
    malformed,
  };
  let definitionDepth = 0;

  for (const command of commands) {
    const { name, args } = command;
    if (name === 'function' || name === 'macro') {
      definitionDepth += 1;
      continue;
    }
    if (name === 'endfunction' || name === 'endmacro') {
      definitionDepth = Math.max(0, definitionDepth - 1);
      continue;
    }
    if (definitionDepth > 0) {
      continue;
    }
    switch (name) {
      case 'cmake_minimum_required': {
        const at = args.findIndex((a) => a.toUpperCase() === 'VERSION');
        if (at >= 0 && args[at + 1]) {
          info.minimumVersion = args[at + 1];
        }
        break;
      }
      case 'project': {
        info.projectName = args[0];
        for (let k = 1; k < args.length; k++) {
          const keyword = args[k].toUpperCase();
          if (keyword === 'VERSION' && args[k + 1]) {
            info.projectVersion = args[k + 1];
            k += 1;
          } else if (keyword === 'LANGUAGES') {
            for (k += 1; k < args.length; k++) {
              if (['DESCRIPTION', 'HOMEPAGE_URL', 'VERSION'].includes(
                args[k].toUpperCase(),
              )) {
                k -= 1;
                break;
              }
              info.languages.push(args[k]);
            }
          } else if (keyword === 'DESCRIPTION' || keyword === 'HOMEPAGE_URL') {
            k += 1;
          } else if (info.languages.length === 0 && !info.projectVersion) {
            // Old style: project(name C CXX).
            info.languages.push(args[k]);
          }
        }
        break;
      }
      case 'add_executable':
      case 'add_library':
      case 'add_custom_target': {
        const targetName = args[0];
        if (!targetName) {
          break;
        }
        const rest = args.slice(1);
        const upper = rest.map((a) => a.toUpperCase());
        const alias = upper.includes('ALIAS');
        const libraryType = upper.find((a) => LIBRARY_TYPES.has(a));
        const sources = rest.filter(
          (a) =>
            !TARGET_FLAGS.has(a.toUpperCase()) &&
            !LIBRARY_TYPES.has(a.toUpperCase()),
        );
        info.targets.push({
          name: targetName,
          kind: alias
            ? 'alias'
            : name === 'add_executable'
              ? 'executable'
              : name === 'add_library'
                ? 'library'
                : 'custom',
          libraryType: libraryType?.toLowerCase(),
          imported: upper.includes('IMPORTED'),
          sourceCount: alias ? 0 : sources.length,
          line: command.line,
        });
        break;
      }
      case 'find_package': {
        if (!args[0]) {
          break;
        }
        const upper = args.map((a) => a.toUpperCase());
        const components: string[] = [];
        for (const keyword of ['COMPONENTS', 'OPTIONAL_COMPONENTS']) {
          const at = upper.indexOf(keyword);
          if (at >= 0) {
            for (let k = at + 1; k < args.length; k++) {
              if (
                ['REQUIRED', 'QUIET', 'CONFIG', 'MODULE', 'COMPONENTS',
                  'OPTIONAL_COMPONENTS', 'NAMES', 'PATHS', 'HINTS',
                  'NO_DEFAULT_PATH'].includes(upper[k])
              ) {
                break;
              }
              components.push(args[k]);
            }
          }
        }
        info.packages.push({
          name: args[0],
          version:
            args[1] && /^[\d]/.test(args[1]) ? args[1] : undefined,
          required: upper.includes('REQUIRED'),
          components,
        });
        break;
      }
      case 'option': {
        if (args[0]) {
          info.options.push({
            name: args[0],
            defaultValue: args[2],
            secret: isSecretVariableName(args[0]),
          });
        }
        break;
      }
      case 'set': {
        const varName = args[0];
        if (!varName) {
          break;
        }
        const upper = args.map((a) => a.toUpperCase());
        const cacheAt = upper.indexOf('CACHE');
        const valueArgs = (cacheAt >= 0 ? args.slice(1, cacheAt) : args.slice(1))
          .filter((a) => a.toUpperCase() !== 'PARENT_SCOPE');
        info.variables.push({
          name: varName,
          value: valueArgs.join(' '),
          secret: isSecretVariableName(varName),
          cache: cacheAt >= 0,
        });
        if (varName === 'CMAKE_CXX_STANDARD' && valueArgs[0]) {
          info.cxxStandard = valueArgs[0];
        }
        if (varName === 'CMAKE_C_STANDARD' && valueArgs[0]) {
          info.cStandard = valueArgs[0];
        }
        break;
      }
      case 'add_subdirectory': {
        if (args[0]) {
          info.subdirectories.push(args[0]);
        }
        break;
      }
      case 'install': {
        info.installCount += 1;
        if (args[0]) {
          info.installKinds.push(args[0].toLowerCase());
        }
        break;
      }
      case 'enable_testing': {
        info.testingEnabled = true;
        break;
      }
      case 'include': {
        if (args.some((a) => a === 'CTest')) {
          info.testingEnabled = true;
        }
        break;
      }
      case 'add_test': {
        info.testCount += 1;
        break;
      }
      case 'target_link_libraries': {
        if (args[0]) {
          const existing = info.links.get(args[0]) ?? [];
          existing.push(...groupedItems(args.slice(1)));
          info.links.set(args[0], existing);
        }
        break;
      }
      case 'target_include_directories': {
        if (args[0]) {
          const rest = args
            .slice(1)
            .filter((a) => !['SYSTEM', 'BEFORE'].includes(a.toUpperCase()));
          const existing = info.includes.get(args[0]) ?? [];
          existing.push(...groupedItems(rest));
          info.includes.set(args[0], existing);
        }
        break;
      }
      case 'target_compile_features': {
        for (const arg of args.slice(1)) {
          const match = /^cxx_std_(\d+)$/.exec(arg);
          if (match && !info.cxxStandard) {
            info.cxxStandard = match[1];
          }
        }
        break;
      }
      default: {
        if (!KNOWN_COMMANDS.has(name)) {
          info.unknown.set(name, (info.unknown.get(name) ?? 0) + 1);
        }
      }
    }
  }
  return info;
}

/** Subdirectory names a handler should read one level deep. */
export function cmakeSubdirectories(text: string): string[] {
  return parseCMake(text)
    .subdirectories.filter(
      (dir) => !dir.includes('$') && !dir.startsWith('/') && !/^[A-Za-z]:/.test(dir),
    )
    .slice(0, CMAKE_SUBDIR_CAP);
}

function capped(
  items: string[],
  cap: number,
  language: CMakeLanguage,
): string {
  const shown = items.slice(0, cap);
  const rest = items.length - shown.length;
  if (rest <= 0) {
    return shown.join(', ');
  }
  return language === 'hi'
    ? `${shown.join(', ')}, और ${rest} और`
    : `${shown.join(', ')}, and ${rest} more`;
}

function malformedWarning(
  info: CMakeInfo,
  language: CMakeLanguage,
): string | undefined {
  if (info.malformed.length === 0) {
    return undefined;
  }
  const lines = [...new Set(info.malformed)].slice(0, 4).join(', ');
  return language === 'hi'
    ? `चेतावनी: कुछ हिस्सा ठीक से नहीं पढ़ा गया (लाइन ${lines}), इसलिए यह जानकारी अधूरी हो सकती है।`
    : `Warning: part of the file did not parse cleanly (line ${lines}), so this may be incomplete.`;
}

function targetLabel(target: CMakeTarget, language: CMakeLanguage): string {
  const kind =
    language === 'hi'
      ? target.kind === 'executable'
        ? 'executable'
        : target.kind === 'library'
          ? `${target.libraryType ? `${target.libraryType} ` : ''}library`
          : target.kind
      : target.kind === 'library' && target.libraryType
        ? `${target.libraryType} library`
        : target.kind;
  const notes = [kind];
  if (target.imported) {
    notes.push('imported');
  }
  if (target.kind === 'executable' || target.kind === 'library') {
    notes.push(
      language === 'hi'
        ? `${target.sourceCount} source ${target.sourceCount === 1 ? 'फाइल' : 'फाइलें'}`
        : `${target.sourceCount} source ${target.sourceCount === 1 ? 'file' : 'files'}`,
    );
  }
  return `${target.name} (${notes.join(', ')})`;
}

interface MergedSub {
  dir: string;
  info?: CMakeInfo;
  problem?: 'missing' | 'tooLarge';
}

function mergedSubs(subs: CMakeSubdir[]): MergedSub[] {
  return subs.slice(0, CMAKE_SUBDIR_CAP).map((sub) => ({
    dir: sub.dir,
    info: sub.text !== undefined ? parseCMake(sub.text) : undefined,
    problem: sub.problem,
  }));
}

export function formatCMakeExplain(
  text: string,
  language: CMakeLanguage = 'en',
  fileName = 'CMakeLists.txt',
  subs: CMakeSubdir[] = [],
): string {
  const info = parseCMake(text);
  const subInfos = mergedSubs(subs);
  const warning = malformedWarning(info, language);
  const parts: string[] = [];
  parts.push(
    language === 'hi'
      ? `यह ${fileName} है। मैंने cmake नहीं चलाया; यह सिर्फ पढ़ना है, configure या build कुछ नहीं हुआ।`
      : `This is the ${fileName}. I did not run cmake; this is read-only, nothing was configured or built.`,
  );
  if (info.minimumVersion) {
    parts.push(
      language === 'hi'
        ? `कम से कम CMake version ${info.minimumVersion} चाहिए।`
        : `It needs CMake ${info.minimumVersion} or newer.`,
    );
  }
  if (info.projectName) {
    const version = info.projectVersion
      ? language === 'hi'
        ? `, version ${info.projectVersion}`
        : `, version ${info.projectVersion}`
      : '';
    const languages =
      info.languages.length > 0
        ? language === 'hi'
          ? `, भाषाएँ: ${info.languages.join(', ')}`
          : `, languages: ${info.languages.join(', ')}`
        : '';
    parts.push(
      language === 'hi'
        ? `Project ${info.projectName} है${version}${languages}।`
        : `The project is ${info.projectName}${version}${languages}.`,
    );
  }
  const executables = info.targets.filter((t) => t.kind === 'executable');
  const libraries = info.targets.filter((t) => t.kind === 'library');
  const others = info.targets.filter(
    (t) => t.kind !== 'executable' && t.kind !== 'library',
  );
  if (info.targets.length > 0) {
    parts.push(
      language === 'hi'
        ? `${info.targets.length} targets हैं (${executables.length} executable, ${libraries.length} library${others.length > 0 ? `, ${others.length} अन्य` : ''}): ${capped(info.targets.map((t) => targetLabel(t, language)), CMAKE_TARGET_CAP, language)}।`
        : `${info.targets.length} ${info.targets.length === 1 ? 'target' : 'targets'} (${executables.length} ${executables.length === 1 ? 'executable' : 'executables'}, ${libraries.length} ${libraries.length === 1 ? 'library' : 'libraries'}${others.length > 0 ? `, ${others.length} other` : ''}): ${capped(info.targets.map((t) => targetLabel(t, language)), CMAKE_TARGET_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'इस फाइल में कोई target नहीं बनाया गया।'
        : 'No targets are defined in this file.',
    );
  }
  if (info.packages.length > 0) {
    const labels = info.packages.map((pkg) => {
      const notes: string[] = [];
      if (pkg.version) {
        notes.push(pkg.version);
      }
      if (pkg.required) {
        notes.push('required');
      }
      if (pkg.components.length > 0) {
        notes.push(
          language === 'hi'
            ? `components: ${pkg.components.join(', ')}`
            : `components: ${pkg.components.join(', ')}`,
        );
      }
      return notes.length > 0 ? `${pkg.name} (${notes.join('; ')})` : pkg.name;
    });
    parts.push(
      language === 'hi'
        ? `find_package से ${info.packages.length} packages माँगे गए हैं: ${capped(labels, CMAKE_TARGET_CAP, language)}।`
        : `It finds ${info.packages.length} ${info.packages.length === 1 ? 'package' : 'packages'}: ${capped(labels, CMAKE_TARGET_CAP, language)}.`,
    );
  }
  if (info.options.length > 0) {
    const labels = info.options.map((option) => {
      if (option.secret) {
        return language === 'hi'
          ? `${option.name} (value छिपी है)`
          : `${option.name} (value hidden)`;
      }
      return option.defaultValue !== undefined
        ? `${option.name} (default ${option.defaultValue})`
        : option.name;
    });
    parts.push(
      language === 'hi'
        ? `${info.options.length} options हैं: ${capped(labels, CMAKE_TARGET_CAP, language)}।`
        : `${info.options.length} ${info.options.length === 1 ? 'option' : 'options'}: ${capped(labels, CMAKE_TARGET_CAP, language)}.`,
    );
  }
  if (info.cxxStandard || info.cStandard) {
    const standards: string[] = [];
    if (info.cxxStandard) {
      standards.push(`C++${info.cxxStandard}`);
    }
    if (info.cStandard) {
      standards.push(`C${info.cStandard}`);
    }
    parts.push(
      language === 'hi'
        ? `भाषा standard ${standards.join(' और ')} रखा गया है।`
        : `The language standard is set to ${standards.join(' and ')}.`,
    );
  }
  if (info.variables.length > 0) {
    const labels = info.variables.map((variable) => {
      if (variable.secret) {
        return language === 'hi'
          ? `${variable.name} (value छिपी है)`
          : `${variable.name} (value hidden)`;
      }
      const value = speakableArg(variable.value);
      return value ? `${variable.name} = ${value}` : variable.name;
    });
    parts.push(
      language === 'hi'
        ? `${info.variables.length} variables set किए गए हैं: ${capped(labels, CMAKE_TARGET_CAP, language)}।`
        : `${info.variables.length} ${info.variables.length === 1 ? 'variable is' : 'variables are'} set: ${capped(labels, CMAKE_TARGET_CAP, language)}.`,
    );
  }
  if (info.subdirectories.length > 0) {
    parts.push(
      language === 'hi'
        ? `Subdirectories: ${capped(info.subdirectories, CMAKE_TARGET_CAP, language)}।`
        : `Subdirectories: ${capped(info.subdirectories, CMAKE_TARGET_CAP, language)}.`,
    );
    for (const sub of subInfos) {
      if (sub.problem === 'tooLarge') {
        parts.push(
          language === 'hi'
            ? `Subdirectory ${sub.dir} की CMakeLists.txt एक megabyte से बड़ी है, इसलिए उसे नहीं पढ़ा।`
            : `The CMakeLists.txt in subdirectory ${sub.dir} is over one megabyte, so I did not read it.`,
        );
      } else if (sub.problem === 'missing' || !sub.info) {
        parts.push(
          language === 'hi'
            ? `Subdirectory ${sub.dir} में कोई CMakeLists.txt नहीं मिला।`
            : `No CMakeLists.txt was found in subdirectory ${sub.dir}.`,
        );
      } else if (sub.info.targets.length > 0) {
        parts.push(
          language === 'hi'
            ? `Subdirectory ${sub.dir} में ${sub.info.targets.length} targets हैं: ${capped(sub.info.targets.map((t) => targetLabel(t, language)), CMAKE_TARGET_CAP, language)}।`
            : `Subdirectory ${sub.dir} defines ${sub.info.targets.length} ${sub.info.targets.length === 1 ? 'target' : 'targets'}: ${capped(sub.info.targets.map((t) => targetLabel(t, language)), CMAKE_TARGET_CAP, language)}.`,
        );
      } else {
        parts.push(
          language === 'hi'
            ? `Subdirectory ${sub.dir} में कोई target नहीं है।`
            : `Subdirectory ${sub.dir} defines no targets.`,
        );
      }
    }
  }
  if (info.installCount > 0) {
    const kinds = [...new Set(info.installKinds)];
    parts.push(
      language === 'hi'
        ? `${info.installCount} install ${info.installCount === 1 ? 'rule है' : 'rules हैं'}${kinds.length > 0 ? ` (${kinds.join(', ')})` : ''}।`
        : `${info.installCount} install ${info.installCount === 1 ? 'rule' : 'rules'}${kinds.length > 0 ? ` (${kinds.join(', ')})` : ''}.`,
    );
  }
  const subTesting = subInfos.some((sub) => sub.info?.testingEnabled);
  const totalTests =
    info.testCount +
    subInfos.reduce((sum, sub) => sum + (sub.info?.testCount ?? 0), 0);
  if (info.testingEnabled || subTesting || totalTests > 0) {
    parts.push(
      language === 'hi'
        ? `Testing चालू है${totalTests > 0 ? ` और ${totalTests} tests दर्ज हैं` : ''}।`
        : `Testing is enabled${totalTests > 0 ? `, with ${totalTests} ${totalTests === 1 ? 'test' : 'tests'} registered` : ''}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'Testing चालू नहीं दिखती।'
        : 'Testing does not appear to be enabled.',
    );
  }
  if (info.unknown.size > 0) {
    const labels = [...info.unknown.entries()].map(([name, count]) =>
      count > 1 ? `${name} (${count} बार)` : name,
    );
    const labelsEn = [...info.unknown.entries()].map(([name, count]) =>
      count > 1 ? `${name} (${count} times)` : name,
    );
    parts.push(
      language === 'hi'
        ? `कुछ commands गहराई से नहीं पढ़े गए: ${capped(labels, 6, language)}।`
        : `Some commands were counted but not read in detail: ${capped(labelsEn, 6, language)}.`,
    );
  }
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatCMakeTargets(
  text: string,
  language: CMakeLanguage = 'en',
  fileName = 'CMakeLists.txt',
  subs: CMakeSubdir[] = [],
): string {
  const info = parseCMake(text);
  const subInfos = mergedSubs(subs);
  const warning = malformedWarning(info, language);
  const labels = info.targets.map((t) => targetLabel(t, language));
  for (const sub of subInfos) {
    if (sub.info) {
      for (const target of sub.info.targets) {
        labels.push(
          language === 'hi'
            ? `${targetLabel(target, language)} — subdirectory ${sub.dir} में`
            : `${targetLabel(target, language)} in subdirectory ${sub.dir}`,
        );
      }
    }
  }
  if (labels.length === 0) {
    const empty =
      language === 'hi'
        ? `इस ${fileName} में कोई target नहीं मिला।`
        : `This ${fileName} defines no targets.`;
    return warning ? `${empty} ${warning}` : empty;
  }
  const list =
    language === 'hi'
      ? `इस CMake project में ${labels.length} targets हैं: ${capped(labels, CMAKE_LIST_CAP, language)}।`
      : `This CMake project has ${labels.length} ${labels.length === 1 ? 'target' : 'targets'}: ${capped(labels, CMAKE_LIST_CAP, language)}.`;
  return warning ? `${list} ${warning}` : list;
}

function describeGroups(
  groups: CMakeLinkItem[],
  language: CMakeLanguage,
): string {
  return groups
    .map((group) => {
      const items = capped(group.items, CMAKE_LIST_CAP, language);
      return group.visibility ? `${group.visibility}: ${items}` : items;
    })
    .join('; ');
}

export function formatCMakeTargetLinks(
  text: string,
  targetName: string,
  language: CMakeLanguage = 'en',
  fileName = 'CMakeLists.txt',
  subs: CMakeSubdir[] = [],
): string {
  const info = parseCMake(text);
  const subInfos = mergedSubs(subs);
  const warning = malformedWarning(info, language);
  const wanted = targetName.trim();
  const allTargets: { target: CMakeTarget; dir?: string }[] = [
    ...info.targets.map((target) => ({ target })),
    ...subInfos.flatMap((sub) =>
      (sub.info?.targets ?? []).map((target) => ({ target, dir: sub.dir })),
    ),
  ];
  if (!wanted) {
    const ask =
      language === 'hi'
        ? `कौनसा target? Targets हैं: ${capped(allTargets.map((e) => e.target.name), CMAKE_LIST_CAP, language)}।`
        : `Which target? This ${fileName} has: ${capped(allTargets.map((e) => e.target.name), CMAKE_LIST_CAP, language)}.`;
    return warning ? `${ask} ${warning}` : ask;
  }
  const found = allTargets.find((entry) => entry.target.name === wanted);
  const owner =
    info.links.has(wanted) || info.includes.has(wanted)
      ? info
      : subInfos.find(
          (sub) => sub.info?.links.has(wanted) || sub.info?.includes.has(wanted),
        )?.info;
  if (!found && !owner) {
    const missing =
      language === 'hi'
        ? `इस CMake project में ${wanted} नाम का कोई target नहीं है। Targets हैं: ${capped(allTargets.map((e) => e.target.name), CMAKE_LIST_CAP, language)}।`
        : `This CMake project has no target named ${wanted}. Its targets are: ${capped(allTargets.map((e) => e.target.name), CMAKE_LIST_CAP, language)}.`;
    return warning ? `${missing} ${warning}` : missing;
  }
  const parts: string[] = [];
  if (found) {
    const where = found.dir
      ? language === 'hi'
        ? `, subdirectory ${found.dir} में`
        : ` in subdirectory ${found.dir}`
      : '';
    parts.push(
      language === 'hi'
        ? `${targetLabel(found.target, language)} है${where}।`
        : `${wanted} is ${targetLabel(found.target, language).slice(wanted.length + 2, -1)}${where}.`,
    );
  }
  const links = owner?.links.get(wanted) ?? [];
  if (links.length > 0) {
    parts.push(
      language === 'hi'
        ? `यह इनसे link करता है: ${describeGroups(links, language)}।`
        : `It links: ${describeGroups(links, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'इसके लिए कोई target_link_libraries नहीं मिला।'
        : 'No target_link_libraries were found for it.',
    );
  }
  const includes = owner?.includes.get(wanted) ?? [];
  if (includes.length > 0) {
    parts.push(
      language === 'hi'
        ? `Include directories: ${describeGroups(includes, language)}।`
        : `Include directories: ${describeGroups(includes, language)}.`,
    );
  }
  parts.push(
    language === 'hi'
      ? 'मैंने cmake नहीं चलाया; यह सिर्फ पढ़ना है।'
      : 'I did not run cmake; this is read-only.',
  );
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatCMakeNoFile(
  openName: string | undefined,
  language: CMakeLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `खुली फाइल ${openName} है, CMakeLists.txt नहीं, और इस फोल्डर से project folder तक कोई CMakeLists.txt नहीं मिला। पहले वह फाइल खोलिए।`
      : 'कोई CMakeLists.txt नहीं मिला। पहले वह फाइल खोलिए, फिर पूछिए।';
  }
  return openName
    ? `The open file is ${openName}, not a CMakeLists.txt, and I found no CMakeLists.txt beside it or up to the project folder. Open the CMakeLists.txt first.`
    : 'I found no CMakeLists.txt. Open that file first, then ask again.';
}

export function formatCMakeTooLarge(
  fileName: string,
  language: CMakeLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
    : `${fileName} is over one megabyte, so I did not read it.`;
}
