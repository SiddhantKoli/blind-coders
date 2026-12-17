/**
 * Makefile reader — pure TypeScript, no VS Code dependency.
 * Parses a Makefile / makefile / GNUmakefile statically and
 * speaks its shape: the default target, target names (pattern
 * and double-colon rules named as such), prerequisites, recipe
 * shape (command count and the program each command starts
 * with, never the full line), variables, includes (named, not
 * followed), .PHONY targets and conditional blocks.
 *
 * Read-only by construction: nothing here runs make, expands
 * variables by executing $(shell …), or follows an include.
 * Secret-looking variable values (KEY / TOKEN / SECRET /
 * PASSWORD and friends) are never spoken — names only — and a
 * recipe line is only ever summarized by its first program, so
 * a secret assignment inside a recipe cannot leak either.
 * Lines that do not parse are reported by number, never
 * half-read silently.
 */

export type MakefileLanguage = 'en' | 'hi';

export const MAKEFILE_TARGET_CAP = 8;
export const MAKEFILE_LIST_CAP = 12;
export const MAKEFILE_PROGRAM_CAP = 8;

export interface MakeVariable {
  name: string;
  operator: string;
  /** Raw value; spoken only when the name is not secret-looking. */
  value: string;
  secret: boolean;
  line: number;
}

export interface MakeTarget {
  name: string;
  prerequisites: string[];
  orderOnlyPrerequisites: string[];
  /** Recipe command lines, prefix characters (@, -, +) kept. */
  recipe: string[];
  pattern: boolean;
  doubleColon: boolean;
  phony: boolean;
  special: boolean;
  targetVariables: MakeVariable[];
  line: number;
}

export interface MakeInclude {
  files: string[];
  optional: boolean;
  line: number;
}

export interface MakefileInfo {
  targets: MakeTarget[];
  variables: MakeVariable[];
  includes: MakeInclude[];
  phony: string[];
  /** Opening conditional directives, e.g. ['ifeq', 'ifdef']. */
  conditionals: string[];
  defaultTarget?: string;
  malformed: number[];
}

export function isMakefileName(name: string): boolean {
  return name === 'Makefile' || name === 'makefile' || name === 'GNUmakefile';
}

const SECRET_SEGMENTS = new Set([
  'KEY',
  'TOKEN',
  'SECRET',
  'SECRETS',
  'PASSWORD',
  'PASSWD',
  'CREDENTIAL',
  'CREDENTIALS',
  'AUTH',
  'PRIVATE',
  'SESSION',
  'COOKIE',
  'CERTIFICATE',
  'APIKEY',
]);

/** True when a variable name looks like it holds a secret. */
export function isSecretVariableName(name: string): boolean {
  const segments = name
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  return segments.some((segment) => SECRET_SEGMENTS.has(segment));
}

/** Strip an unescaped # comment from a non-recipe line. */
function stripComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '#' && line[i - 1] !== '\\') {
      return line.slice(0, i).replace(/\\#/g, '#');
    }
  }
  return line.replace(/\\#/g, '#');
}

/**
 * Join backslash-continued lines into logical lines, keeping
 * each logical line's first physical line number. A recipe
 * continuation stays one command, as make sees it.
 */
function logicalLines(
  text: string,
): { text: string; line: number; recipe: boolean }[] {
  const physical = text.split(/\r\n|\r|\n/);
  const out: { text: string; line: number; recipe: boolean }[] = [];
  for (let i = 0; i < physical.length; i++) {
    const start = i + 1;
    let line = physical[i];
    const recipe = line.startsWith('\t');
    while (/\\$/.test(line) && i + 1 < physical.length) {
      i += 1;
      // Make folds the backslash-newline (and leading space on
      // the next line, outside recipes) into one space.
      line = `${line.slice(0, -1).replace(/\s+$/, '')} ${physical[i].replace(/^\t/, '').trimStart()}`;
    }
    out.push({ text: line, line: start, recipe });
  }
  return out;
}

/** Split on whitespace, keeping $(…) / ${…} groups together. */
function splitWords(text: string): string[] {
  const words: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(' || ch === '{') {
      depth += 1;
    } else if ((ch === ')' || ch === '}') && depth > 0) {
      depth -= 1;
    }
    if (/\s/.test(ch) && depth === 0) {
      if (current) {
        words.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) {
    words.push(current);
  }
  return words;
}

/**
 * Index of the first top-level ':' that is a rule colon — not
 * inside $(…), and not the ':=' / '::=' of an assignment.
 * Returns -1 when there is none. `doubleColon` reports '::'
 * rules (but not '::=' assignments).
 */
function ruleColon(
  text: string,
): { index: number; doubleColon: boolean } | undefined {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '{') {
      depth += 1;
    } else if ((ch === ')' || ch === '}') && depth > 0) {
      depth -= 1;
    } else if (ch === ':' && depth === 0) {
      const next = text[i + 1];
      if (next === '=') {
        return undefined; // := assignment, not a rule
      }
      if (next === ':') {
        if (text[i + 2] === '=') {
          return undefined; // ::= assignment
        }
        return { index: i, doubleColon: true };
      }
      return { index: i, doubleColon: false };
    }
  }
  return undefined;
}

const VARIABLE =
  /^(?:(export|override|private)\s+)*(\.?[A-Za-z0-9_][A-Za-z0-9_.-]*)\s*(\?=|::=|:=|\+=|!=|=)\s*(.*)$/;
const CONDITIONAL_OPEN = /^(ifeq|ifneq|ifdef|ifndef)\b\s*(.*)$/;

export function parseMakefile(text: string): MakefileInfo {
  const info: MakefileInfo = {
    targets: [],
    variables: [],
    includes: [],
    phony: [],
    conditionals: [],
    malformed: [],
  };
  const byName = new Map<string, MakeTarget>();
  let current: MakeTarget[] = [];
  let conditionalDepth = 0;
  let defineName: string | undefined;
  let recipePrefix = '\t';

  const targetFor = (name: string, line: number): MakeTarget => {
    const existing = byName.get(name);
    if (existing) {
      return existing;
    }
    const target: MakeTarget = {
      name,
      prerequisites: [],
      orderOnlyPrerequisites: [],
      recipe: [],
      pattern: name.includes('%'),
      doubleColon: false,
      phony: false,
      special: name.startsWith('.'),
      targetVariables: [],
      line,
    };
    byName.set(name, target);
    info.targets.push(target);
    return target;
  };

  for (const logical of logicalLines(text)) {
    const { line } = logical;
    const raw = logical.text;

    if (defineName !== undefined) {
      if (/^endef\b/.test(raw.trim())) {
        defineName = undefined;
      }
      continue; // define body is the variable's value, not rules
    }

    const isRecipe =
      logical.recipe ||
      (recipePrefix !== '\t' && raw.startsWith(recipePrefix));
    if (isRecipe) {
      const command = raw.slice(recipePrefix.length).trim();
      if (!command || command.startsWith('#')) {
        continue;
      }
      if (current.length === 0) {
        info.malformed.push(line); // recipe with no rule above it
        continue;
      }
      for (const target of current) {
        target.recipe.push(command);
      }
      continue;
    }

    const code = stripComment(raw).trim();
    if (!code) {
      continue;
    }

    const define = /^define\s+([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*(?:[:?+!]?=)?$/.exec(
      code,
    );
    if (define) {
      defineName = define[1];
      info.variables.push({
        name: define[1],
        operator: 'define',
        value: '',
        secret: isSecretVariableName(define[1]),
        line,
      });
      current = [];
      continue;
    }
    if (/^endef\b/.test(code)) {
      info.malformed.push(line);
      continue;
    }

    const conditional = CONDITIONAL_OPEN.exec(code);
    if (conditional) {
      const [, kind, rest] = conditional;
      const wellFormed =
        kind === 'ifdef' || kind === 'ifndef'
          ? /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(rest.trim())
          : /^\(.*\)$/.test(rest.trim()) || /^"[^"]*"\s+"[^"]*"$/.test(rest.trim()) || /^'[^']*'\s+'[^']*'$/.test(rest.trim());
      if (!wellFormed) {
        info.malformed.push(line);
      }
      info.conditionals.push(kind);
      conditionalDepth += 1;
      current = [];
      continue;
    }
    if (/^else\b/.test(code)) {
      if (conditionalDepth === 0) {
        info.malformed.push(line);
      }
      // "else ifeq …" opens a fresh test inside the same block.
      const nested = /^else\s+(ifeq|ifneq|ifdef|ifndef)\b/.exec(code);
      if (nested) {
        info.conditionals.push(nested[1]);
      }
      current = [];
      continue;
    }
    if (/^endif\b/.test(code)) {
      if (conditionalDepth === 0) {
        info.malformed.push(line);
      } else {
        conditionalDepth -= 1;
      }
      current = [];
      continue;
    }

    const include = /^(-include|sinclude|include)\s+(.+)$/.exec(code);
    if (include) {
      info.includes.push({
        files: splitWords(include[2]),
        optional: include[1] !== 'include',
        line,
      });
      current = [];
      continue;
    }

    // A bare function call line, e.g. $(info …) / $(eval …):
    // a directive we name nowhere and never evaluate.
    if (/^\$\([^)]*\)$/.test(code) || /^\$\{[^}]*\}$/.test(code)) {
      current = [];
      continue;
    }

    // vpath / unexport / export of bare names: directives with
    // no target or variable value to speak.
    if (/^(?:vpath|unexport)\b/.test(code)) {
      current = [];
      continue;
    }
    if (/^export\s+[A-Za-z0-9_][A-Za-z0-9_.\s-]*$/.test(code)) {
      current = [];
      continue;
    }

    const variable = VARIABLE.exec(code);
    if (variable) {
      const [, , name, operator, value] = variable;
      const entry: MakeVariable = {
        name,
        operator,
        value: value.trim(),
        secret: isSecretVariableName(name),
        line,
      };
      const existing = info.variables.findIndex((v) => v.name === name);
      if (existing >= 0 && operator !== '+=') {
        info.variables[existing] = entry;
      } else if (existing >= 0) {
        info.variables[existing] = {
          ...info.variables[existing],
          value: `${info.variables[existing].value} ${entry.value}`.trim(),
        };
      } else {
        info.variables.push(entry);
      }
      if (name === '.RECIPEPREFIX' && entry.value) {
        recipePrefix = entry.value[0];
      }
      current = [];
      continue;
    }

    const colon = ruleColon(code);
    if (colon) {
      const lhs = code.slice(0, colon.index).trim();
      const rhs = code
        .slice(colon.index + (colon.doubleColon ? 2 : 1))
        .trim();
      const names = splitWords(lhs);
      if (
        names.length === 0 ||
        names.some((name) => name.includes('=') || name.includes(';'))
      ) {
        info.malformed.push(line);
        current = [];
        continue;
      }

      // Static pattern rule: targets: target-pattern: prereq-patterns
      let rest = rhs;
      let staticPattern = false;
      const second = ruleColon(rhs);
      if (second && !colon.doubleColon) {
        const patternPart = rhs.slice(0, second.index).trim();
        if (patternPart.includes('%') && splitWords(patternPart).length === 1) {
          staticPattern = true;
          rest = rhs
            .slice(second.index + (second.doubleColon ? 2 : 1))
            .trim();
        }
      }

      // Inline recipe after ';' belongs to the rule.
      let inlineRecipe: string | undefined;
      const semi = rest.indexOf(';');
      if (semi >= 0) {
        inlineRecipe = rest.slice(semi + 1).trim();
        rest = rest.slice(0, semi).trim();
      }

      // Target-specific variable: build: CFLAGS = -O2
      const targetVariable = VARIABLE.exec(rest);
      if (targetVariable && !staticPattern) {
        const [, , name, operator, value] = targetVariable;
        current = names.map((name2) => targetFor(name2, line));
        for (const target of current) {
          target.targetVariables.push({
            name,
            operator,
            value: value.trim(),
            secret: isSecretVariableName(name),
            line,
          });
        }
        current = [];
        continue;
      }

      const [normalPart, orderOnlyPart] = rest.split('|');
      const prerequisites = splitWords(normalPart ?? '');
      const orderOnly = splitWords(orderOnlyPart ?? '');

      if (names.length === 1 && names[0] === '.PHONY') {
        for (const name of prerequisites) {
          if (!info.phony.includes(name)) {
            info.phony.push(name);
          }
          const target = byName.get(name);
          if (target) {
            target.phony = true;
          }
        }
        current = [];
        continue;
      }

      current = names.map((name) => {
        const target = targetFor(name, line);
        if (colon.doubleColon) {
          target.doubleColon = true;
        }
        if (staticPattern) {
          target.pattern = true;
        }
        if (info.phony.includes(name)) {
          target.phony = true;
        }
        for (const prereq of prerequisites) {
          if (!target.prerequisites.includes(prereq)) {
            target.prerequisites.push(prereq);
          }
        }
        for (const prereq of orderOnly) {
          if (!target.orderOnlyPrerequisites.includes(prereq)) {
            target.orderOnlyPrerequisites.push(prereq);
          }
        }
        if (inlineRecipe) {
          target.recipe.push(inlineRecipe);
        }
        return target;
      });
      continue;
    }

    // Anything else — including a space-indented would-be
    // recipe ("missing separator" to make) — did not parse.
    info.malformed.push(line);
    current = [];
  }

  if (defineName !== undefined || conditionalDepth > 0) {
    // Unterminated define / conditional: warn, naming the end.
    info.malformed.push(logicalLines(text).length);
  }

  const defaultGoal = info.variables.find(
    (variable) => variable.name === '.DEFAULT_GOAL',
  );
  if (defaultGoal?.value) {
    info.defaultTarget = splitWords(defaultGoal.value)[0];
  } else {
    info.defaultTarget = info.targets.find(
      (target) => !target.special && !target.pattern,
    )?.name;
  }
  return info;
}

/**
 * The program a recipe command starts with — the only part of
 * a recipe line ever spoken. Prefix characters, leading
 * environment assignments and shell keywords are skipped; a
 * $(VAR) program is named as that variable. A line that is
 * only assignments is named by the variable, never its value.
 */
export function recipeProgram(command: string): string {
  let rest = command.trim().replace(/^[@\-+]+/, '').trim();
  // Leading shell keywords / grouping: "if …", "(cd …".
  rest = rest.replace(/^(?:if|then|else|elif|while|until|do|!|\(|\{)\s+/, '');
  const words = splitWords(rest);
  for (let i = 0; i < words.length; i++) {
    const word = words[i].replace(/^["']|["']$/, '');
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(word);
    if (assignment) {
      if (i === words.length - 1) {
        return `assignment to ${assignment[1]}`;
      }
      continue; // FOO=bar command … — the command is the program
    }
    if (word === 'export' || word === 'readonly' || word === 'local') {
      const next = words[i + 1];
      const named = next ? /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(next) : undefined;
      return named ? `assignment to ${named[1]}` : word;
    }
    const variableProgram = /^\$\(([^)]+)\)$/.exec(word) ?? /^\$\{([^}]+)\}$/.exec(word);
    if (variableProgram) {
      return `variable ${variableProgram[1]}`;
    }
    // Path programs are spoken by their base name: ./bin/tool.
    const base = word.split('/').pop() ?? word;
    return base || word;
  }
  return 'a command';
}

// ---------------------------------------------------------- speaking

function capped(
  items: string[],
  cap: number,
  language: MakefileLanguage,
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
  info: MakefileInfo,
  language: MakefileLanguage,
): string | undefined {
  if (info.malformed.length === 0) {
    return undefined;
  }
  const lines = info.malformed.slice(0, 4).join(', ');
  return language === 'hi'
    ? `चेतावनी: ${info.malformed.length} ${info.malformed.length === 1 ? 'लाइन' : 'लाइनें'} समझ नहीं आईं (लाइन ${lines}), इसलिए यह जानकारी अधूरी हो सकती है।`
    : `Warning: ${info.malformed.length} ${info.malformed.length === 1 ? 'line' : 'lines'} did not parse (line ${lines}), so this may be incomplete.`;
}

function targetLabel(
  target: MakeTarget,
  info: MakefileInfo,
  language: MakefileLanguage,
): string {
  const notes: string[] = [];
  if (target.name === info.defaultTarget) {
    notes.push(language === 'hi' ? 'default' : 'default');
  }
  if (target.pattern) {
    notes.push(language === 'hi' ? 'pattern rule' : 'pattern rule');
  }
  if (target.doubleColon) {
    notes.push('double-colon');
  }
  if (target.phony) {
    notes.push('.PHONY');
  }
  return notes.length > 0 ? `${target.name} (${notes.join(', ')})` : target.name;
}

function visibleTargets(info: MakefileInfo): MakeTarget[] {
  return info.targets.filter((target) => !target.special);
}

export function formatMakefileExplain(
  text: string,
  language: MakefileLanguage = 'en',
  fileName = 'Makefile',
): string {
  const info = parseMakefile(text);
  const targets = visibleTargets(info);
  const warning = malformedWarning(info, language);
  if (
    targets.length === 0 &&
    info.variables.length === 0 &&
    info.includes.length === 0
  ) {
    const empty =
      language === 'hi'
        ? `इस ${fileName} में कोई target या variable नहीं मिला — यह खाली या अधूरी लगती है। मैंने make नहीं चलाया; यह सिर्फ पढ़ना है।`
        : `This ${fileName} has no targets or variables — it looks empty or incomplete. I did not run make; this is read-only.`;
    return warning ? `${empty} ${warning}` : empty;
  }
  const parts: string[] = [];
  parts.push(
    language === 'hi'
      ? `यह ${fileName} है। मैंने make नहीं चलाया; यह सिर्फ पढ़ना है।`
      : `This is the ${fileName}. I did not run make; this is read-only.`,
  );
  if (info.defaultTarget) {
    parts.push(
      language === 'hi'
        ? `Default target ${info.defaultTarget} है।`
        : `The default target is ${info.defaultTarget}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'कोई default target नहीं मिला।'
        : 'No default target was found.',
    );
  }
  if (targets.length > 0) {
    parts.push(
      language === 'hi'
        ? `${targets.length} ${targets.length === 1 ? 'target' : 'targets'} हैं: ${capped(targets.map((t) => targetLabel(t, info, language)), MAKEFILE_TARGET_CAP, language)}।`
        : `${targets.length} ${targets.length === 1 ? 'target' : 'targets'}: ${capped(targets.map((t) => targetLabel(t, info, language)), MAKEFILE_TARGET_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi' ? 'कोई target नहीं है।' : 'There are no targets.',
    );
  }
  if (info.variables.length > 0) {
    const names = info.variables.map((variable) =>
      variable.secret
        ? language === 'hi'
          ? `${variable.name} (value छिपी है)`
          : `${variable.name} (value hidden)`
        : variable.name,
    );
    parts.push(
      language === 'hi'
        ? `${info.variables.length} ${info.variables.length === 1 ? 'variable' : 'variables'} हैं: ${capped(names, MAKEFILE_TARGET_CAP, language)}।`
        : `${info.variables.length} ${info.variables.length === 1 ? 'variable' : 'variables'}: ${capped(names, MAKEFILE_TARGET_CAP, language)}.`,
    );
  }
  if (info.includes.length > 0) {
    const files = info.includes.flatMap((include) =>
      include.files.map((file) =>
        include.optional
          ? language === 'hi'
            ? `${file} (optional)`
            : `${file} (optional)`
          : file,
      ),
    );
    parts.push(
      language === 'hi'
        ? `Include की गई फाइलें: ${capped(files, MAKEFILE_TARGET_CAP, language)} — इन्हें खोला नहीं गया।`
        : `It includes ${capped(files, MAKEFILE_TARGET_CAP, language)} — named only, not followed.`,
    );
  }
  if (info.phony.length > 0) {
    parts.push(
      language === 'hi'
        ? `.PHONY targets: ${capped(info.phony, MAKEFILE_TARGET_CAP, language)}।`
        : `.PHONY targets: ${capped(info.phony, MAKEFILE_TARGET_CAP, language)}.`,
    );
  }
  if (info.conditionals.length > 0) {
    parts.push(
      language === 'hi'
        ? `${info.conditionals.length} conditional ${info.conditionals.length === 1 ? 'block' : 'blocks'} हैं (${capped([...new Set(info.conditionals)], 4, language)})।`
        : `${info.conditionals.length} conditional ${info.conditionals.length === 1 ? 'block' : 'blocks'} (${capped([...new Set(info.conditionals)], 4, language)}).`,
    );
  }
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatMakefileTargets(
  text: string,
  language: MakefileLanguage = 'en',
  fileName = 'Makefile',
): string {
  const info = parseMakefile(text);
  const targets = visibleTargets(info);
  const warning = malformedWarning(info, language);
  if (targets.length === 0) {
    const empty =
      language === 'hi'
        ? `इस ${fileName} में कोई target नहीं मिला।`
        : `This ${fileName} has no targets.`;
    return warning ? `${empty} ${warning}` : empty;
  }
  const list =
    language === 'hi'
      ? `इस ${fileName} में ${targets.length} ${targets.length === 1 ? 'target' : 'targets'} हैं: ${capped(targets.map((t) => targetLabel(t, info, language)), MAKEFILE_LIST_CAP, language)}।`
      : `This ${fileName} has ${targets.length} ${targets.length === 1 ? 'target' : 'targets'}: ${capped(targets.map((t) => targetLabel(t, info, language)), MAKEFILE_LIST_CAP, language)}.`;
  return warning ? `${list} ${warning}` : list;
}

export function formatMakefileTarget(
  text: string,
  targetName: string,
  language: MakefileLanguage = 'en',
  fileName = 'Makefile',
): string {
  const info = parseMakefile(text);
  const targets = visibleTargets(info);
  const warning = malformedWarning(info, language);
  const wanted = targetName.trim();
  if (!wanted) {
    const ask =
      language === 'hi'
        ? `कौनसा target? इस ${fileName} के targets हैं: ${capped(targets.map((t) => t.name), MAKEFILE_LIST_CAP, language)}।`
        : `Which target? This ${fileName} has: ${capped(targets.map((t) => t.name), MAKEFILE_LIST_CAP, language)}.`;
    return warning ? `${ask} ${warning}` : ask;
  }
  const target =
    targets.find((entry) => entry.name === wanted) ??
    info.targets.find((entry) => entry.name === wanted);
  if (!target) {
    const missing =
      language === 'hi'
        ? `इस ${fileName} में ${wanted} नाम का कोई target नहीं है। Targets हैं: ${capped(targets.map((t) => t.name), MAKEFILE_LIST_CAP, language)}।`
        : `This ${fileName} has no target named ${wanted}. Its targets are: ${capped(targets.map((t) => t.name), MAKEFILE_LIST_CAP, language)}.`;
    return warning ? `${missing} ${warning}` : missing;
  }
  const parts: string[] = [];
  const kind =
    language === 'hi'
      ? target.pattern
        ? 'pattern rule'
        : 'target'
      : target.pattern
        ? 'pattern rule'
        : 'target';
  const flags: string[] = [];
  if (target.name === info.defaultTarget) {
    flags.push(language === 'hi' ? 'यह default target है' : 'it is the default target');
  }
  if (target.phony) {
    flags.push(language === 'hi' ? 'यह .PHONY है' : 'it is .PHONY');
  }
  if (target.doubleColon) {
    flags.push(
      language === 'hi' ? 'यह double-colon rule है' : 'it is a double-colon rule',
    );
  }
  parts.push(
    language === 'hi'
      ? `${target.name} एक ${kind} है${flags.length > 0 ? `; ${flags.join('; ')}` : ''}।`
      : `${target.name} is a ${kind}${flags.length > 0 ? `; ${flags.join('; ')}` : ''}.`,
  );
  if (target.prerequisites.length > 0) {
    parts.push(
      language === 'hi'
        ? `इसके prerequisites हैं: ${capped(target.prerequisites, MAKEFILE_LIST_CAP, language)}।`
        : `It depends on: ${capped(target.prerequisites, MAKEFILE_LIST_CAP, language)}.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'इसके कोई prerequisites नहीं हैं।'
        : 'It has no prerequisites.',
    );
  }
  if (target.orderOnlyPrerequisites.length > 0) {
    parts.push(
      language === 'hi'
        ? `Order-only prerequisites: ${capped(target.orderOnlyPrerequisites, MAKEFILE_LIST_CAP, language)}।`
        : `Order-only prerequisites: ${capped(target.orderOnlyPrerequisites, MAKEFILE_LIST_CAP, language)}.`,
    );
  }
  if (target.targetVariables.length > 0) {
    const labels = target.targetVariables.map((variable) => {
      if (variable.secret) {
        return language === 'hi'
          ? `${variable.name} (value छिपी है)`
          : `${variable.name} (value hidden)`;
      }
      const value =
        variable.value.length > 60
          ? `${variable.value.slice(0, 60)}…`
          : variable.value;
      return value ? `${variable.name} = ${value}` : variable.name;
    });
    parts.push(
      language === 'hi'
        ? `Target-specific variables: ${capped(labels, MAKEFILE_TARGET_CAP, language)}।`
        : `Target-specific variables: ${capped(labels, MAKEFILE_TARGET_CAP, language)}.`,
    );
  }
  if (target.recipe.length > 0) {
    const programs = target.recipe.map(recipeProgram);
    parts.push(
      language === 'hi'
        ? `इसकी recipe में ${target.recipe.length} ${target.recipe.length === 1 ? 'command' : 'commands'} हैं, जो इनसे शुरू होते हैं: ${capped(programs, MAKEFILE_PROGRAM_CAP, language)}। पूरी recipe लाइनें नहीं पढ़ी गईं और make नहीं चलाया गया।`
        : `Its recipe has ${target.recipe.length} ${target.recipe.length === 1 ? 'command' : 'commands'}, starting with: ${capped(programs, MAKEFILE_PROGRAM_CAP, language)}. Full recipe lines are not read out, and make was not run.`,
    );
  } else {
    parts.push(
      language === 'hi'
        ? 'इसकी कोई recipe नहीं है; यह सिर्फ prerequisites को जोड़ता है।'
        : 'It has no recipe commands; it only groups its prerequisites.',
    );
  }
  if (warning) {
    parts.push(warning);
  }
  return parts.join(' ');
}

export function formatMakefileNoFile(
  openName: string | undefined,
  language: MakefileLanguage = 'en',
): string {
  if (language === 'hi') {
    return openName
      ? `खुली फाइल ${openName} है, Makefile नहीं, और इस फोल्डर से project folder तक कोई Makefile, makefile या GNUmakefile नहीं मिला। पहले Makefile खोलिए।`
      : 'कोई Makefile, makefile या GNUmakefile नहीं मिला। पहले वह फाइल खोलिए, फिर पूछिए।';
  }
  return openName
    ? `The open file is ${openName}, not a Makefile, and I found no Makefile, makefile or GNUmakefile beside it or up to the project folder. Open the Makefile first.`
    : 'I found no Makefile, makefile or GNUmakefile. Open that file first, then ask again.';
}

export function formatMakefileTooLarge(
  fileName: string,
  language: MakefileLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} एक megabyte से बड़ी है, इसलिए मैंने उसे नहीं पढ़ा।`
    : `${fileName} is over one megabyte, so I did not read it.`;
}
