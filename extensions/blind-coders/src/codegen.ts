/**
  * Natural-language-to-code generation — pure TypeScript, no VS Code
  * dependency, no network, no LLM, no API key.
  *
  * Turns a spoken request ("make a function called login that takes
  * username and password") into exact code text for the active file's
  * language (JavaScript/TypeScript first, Python second), plus where the
  * cursor should land afterwards. Template-based and deterministic: the
  * same phrase always produces the same code.
  *
  * Unknown phrasing returns `undefined` so the caller can fall back to
  * the existing raw-dictate behaviour instead of inserting garbage.
  */

import { parseNumber } from './parser';

export type CodeLanguage = 'javascript' | 'python';

/** Generated code plus where the cursor goes and what to say aloud. */
export interface GeneratedCode {
  /** Code text, lines separated by `\n`, relative indent included. */
  text: string;
  /** Character offset into `text` where the cursor should be placed. */
  cursorOffset: number;
  /** Short spoken summary, e.g. "Created function login". */
  spoken: string;
}

/**
  * Detect the code language from the editor's language id (preferred)
  * or the file name. Unknown files default to JavaScript, the primary
  * language for this feature.
  */
export function detectLanguage(
  fileName: string,
  languageId?: string,
): CodeLanguage {
  const id = (languageId ?? '').toLowerCase();
  if (id === 'python') {
    return 'python';
  }
  if (
    id === 'javascript' ||
    id === 'typescript' ||
    id === 'javascriptreact' ||
    id === 'typescriptreact'
  ) {
    return 'javascript';
  }
  if (/\.py$/i.test(fileName)) {
    return 'python';
  }
  return 'javascript';
}

/** One indentation level, e.g. two spaces, four spaces, or a tab. */
export function indentUnit(insertSpaces: boolean, tabSize: number): string {
  return insertSpaces ? ' '.repeat(Math.max(1, tabSize)) : '\t';
}

/**
  * Turn a spoken value into a code literal: "zero" / "42" -> `0` / `42`,
  * "true" / "false" -> booleans, "null" / "nothing" -> null, "empty
  * string" -> `""`, "empty list" -> `[]`, "empty object" -> `{}`.
  * Anything else is treated as a string literal: "hello" -> `"hello"`.
  * The language only matters for null (Python spells it `None`).
  */
export function spokenValueToLiteral(
  value: string,
  language: CodeLanguage,
): string {
  const text = value.trim().replace(/^["']|["']$/g, '').trim();
  const lower = text.toLowerCase();
  if (lower === 'true') {
    return language === 'python' ? 'True' : 'true';
  }
  if (lower === 'false') {
    return language === 'python' ? 'False' : 'false';
  }
  if (lower === 'null' || lower === 'nothing' || lower === 'none') {
    return language === 'python' ? 'None' : 'null';
  }
  if (lower === 'empty string') {
    return '""';
  }
  if (lower === 'empty list' || lower === 'empty array') {
    return '[]';
  }
  if (lower === 'empty object' || lower === 'empty dictionary') {
    return '{}';
  }
  const num = parseNumber(lower);
  if (num !== undefined) {
    return String(num);
  }
  if (/^-?\d+(\.\d+)?$/.test(lower)) {
    return lower;
  }
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
  * Turn a spoken value into an expression for contexts like `return`:
  * literals stay literals, a single identifier (optionally dotted, e.g.
  * `user.name`) stays code, and anything else becomes a string literal
  * rather than guessed-at code.
  */
export function spokenValueOrExpression(
  value: string,
  language: CodeLanguage,
): string {
  const text = value.trim();
  const lower = text.toLowerCase();
  if (
    lower === 'true' ||
    lower === 'false' ||
    lower === 'null' ||
    lower === 'nothing' ||
    lower === 'none' ||
    lower === 'empty string' ||
    lower === 'empty list' ||
    lower === 'empty array' ||
    lower === 'empty object' ||
    lower === 'empty dictionary' ||
    parseNumber(lower) !== undefined ||
    /^-?\d+(\.\d+)?$/.test(lower)
  ) {
    return spokenValueToLiteral(text, language);
  }
  if (/^[a-zA-Z_$][a-zA-Z0-9_$]*(\.[a-zA-Z_$][a-zA-Z0-9_$]*)*$/.test(text)) {
    return text;
  }
  return spokenValueToLiteral(text, language);
}

/** Escape text for inclusion inside a double-quoted string literal. */
export function escapeString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Split a spoken name ("user name", "user-name", "userName") into words. */
export function splitNameWords(name: string): string[] {
  return name
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s\-_]+/)
    .map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** "user name" -> `userName` (JS/TS identifiers). */
export function toCamelCase(name: string): string {
  const words = splitNameWords(name);
  if (words.length === 0) {
    return '';
  }
  return words[0] + words.slice(1).map(capitalize).join('');
}

/** "user name" -> `user_name` (Python identifiers). */
export function toSnakeCase(name: string): string {
  return splitNameWords(name).join('_');
}

/** "user" / "user service" -> `User` / `UserService` (class names). */
export function toPascalCase(name: string): string {
  return splitNameWords(name).map(capitalize).join('');
}

/** Identifier for a spoken name in the target language's convention. */
export function spokenNameToIdentifier(
  name: string,
  language: CodeLanguage,
): string {
  return language === 'python' ? toSnakeCase(name) : toCamelCase(name);
}

/**
  * Singular form of a plural collection name for a loop variable:
  * "users" -> "user", "categories" -> "category", "people" -> "person",
  * "children" -> "child". Single words pass through unchanged.
  */
export function singularize(name: string): string {
  const lower = name.trim().toLowerCase();
  if (lower === 'people') {
    return 'person';
  }
  if (lower === 'children') {
    return 'child';
  }
  if (lower === 'men') {
    return 'man';
  }
  if (lower === 'women') {
    return 'woman';
  }
  if (/ies$/.test(lower) && lower.length > 3) {
    return lower.slice(0, -3) + 'y';
  }
  if (/(ches|shes|sses|xes|zes)$/.test(lower) && lower.length > 3) {
    return lower.slice(0, -2);
  }
  if (/s$/.test(lower) && lower.length > 1 && !/ss$/.test(lower)) {
    // Words ending in -us / -is ("status", "analysis") are already singular.
    if (/(us|is)$/.test(lower)) {
      return lower;
    }
    return lower.slice(0, -1);
  }
  return lower;
}

/**
  * Translate a spoken condition into a code condition, or `undefined`
  * when it cannot be mapped (the caller then falls back to dictation).
  *
  * Supported, in either language's idiom:
  * - "user is logged in" -> `user.isLoggedIn` / `user.is_logged_in`
  * - "user is not logged in" -> `!user.isLoggedIn` / `not user.is_logged_in`
  * - "users is empty" -> `users.length === 0` / `len(users) == 0`
  * - "count is not empty" -> `count.length > 0` / `len(count) > 0`
  * - "count equals 5" / "count is equal to 5" -> `count === 5` / `count == 5`
  * - "count is greater than 5" / "less than" / "greater than or equal to"
  *   / "less than or equal to" -> `>`, `<`, `>=`, `<=`
  * - a bare identifier ("user") -> a truthiness check on that identifier.
  */
export function spokenConditionToCode(
  condition: string,
  language: CodeLanguage,
): string | undefined {
  const text = condition.trim().toLowerCase();
  if (!text) {
    return undefined;
  }
  const isPython = language === 'python';
  const id = (name: string): string => spokenNameToIdentifier(name, language);

  // "x is logged in" / "x is not logged in".
  const loggedIn = text.match(/^(.+?)\s+is\s+(not\s+)?logged in$/);
  if (loggedIn) {
    const subject = id(loggedIn[1]);
    const prop = isPython ? `${subject}.is_logged_in` : `${subject}.isLoggedIn`;
    return loggedIn[2] ? (isPython ? `not ${prop}` : `!${prop}`) : prop;
  }

  // "x is empty" / "x is not empty".
  const empty = text.match(/^(.+?)\s+is\s+(not\s+)?empty$/);
  if (empty) {
    const subject = id(empty[1]);
    if (isPython) {
      return empty[2] ? `len(${subject}) > 0` : `len(${subject}) == 0`;
    }
    return empty[2] ? `${subject}.length > 0` : `${subject}.length === 0`;
  }

  // Comparisons: "x equals 5", "x is equal to 5", "x is greater than 5", ...
  const comparison = text.match(
    /^(.+?)\s+(?:equals?|is\s+equal\s+to|is\s+greater\s+than(?:\s+or\s+equal\s+to)?|is\s+less\s+than(?:\s+or\s+equal\s+to)?|is\s+not\s+equal\s+to)\s+(.+)$/,
  );
  if (comparison) {
    const subject = id(comparison[1]);
    const value = spokenValueToLiteral(comparison[2], language);
    if (/is\s+not\s+equal\s+to/.test(text)) {
      return isPython ? `${subject} != ${value}` : `${subject} !== ${value}`;
    }
    if (/greater\s+than\s+or\s+equal\s+to/.test(text)) {
      return `${subject} >= ${value}`;
    }
    if (/less\s+than\s+or\s+equal\s+to/.test(text)) {
      return `${subject} <= ${value}`;
    }
    if (/greater\s+than/.test(text)) {
      return `${subject} > ${value}`;
    }
    if (/less\s+than/.test(text)) {
      return `${subject} < ${value}`;
    }
    // "equals" / "is equal to" — checked last so "not equal to" above wins.
    return isPython ? `${subject} == ${value}` : `${subject} === ${value}`;
  }

  // Bare identifier: truthiness check.
  if (/^[a-z][a-z0-9]*( [a-z0-9]+)*$/.test(text)) {
    return id(text);
  }
  return undefined;
}

/**
  * Split a spoken parameter list ("username and password", "a, b and c")
  * into identifiers in the target language's convention.
  */
export function parseParams(raw: string, language: CodeLanguage): string[] {
  return raw
    .split(/\s+and\s+|,\s*/)
    .map((p) => spokenNameToIdentifier(p, language))
    .filter(Boolean);
}

/**
  * "make a function called login that takes username and password" ->
  * `function login(username, password) {\n  \n}` (JS/TS) or
  * `def login(username, password):\n    pass` (Python), cursor inside
  * the body. Returns undefined when the request is not a function phrase
  * or the name cannot be read as an identifier.
  */
export function generateFunction(
  request: string,
  language: CodeLanguage,
  unit: string,
): GeneratedCode | undefined {
  const match = request.match(
    /^(?:make|create|add|write|define)?\s*(?:a\s+)?function\s+(?:called\s+|named\s+)?(.+)$/,
  );
  if (!match) {
    return undefined;
  }
  let rest = match[1].trim();
  let params: string[] = [];
  const takes = rest.match(
    /^(.*?)\s+(?:that\s+takes|with\s+(?:parameters?|arguments?|args?)|taking)\s+(.+)$/,
  );
  if (takes) {
    rest = takes[1].trim();
    const rawParams = takes[2].trim();
    params = /^(no|none)\b/.test(rawParams)
      ? []
      : parseParams(rawParams, language);
  }
  if (!/^[a-z][a-z0-9 ]*$/.test(rest)) {
    return undefined;
  }
  const name = spokenNameToIdentifier(rest, language);
  if (!name) {
    return undefined;
  }
  const paramList = params.join(', ');
  const spoken =
    `Created function ${name}` +
    (params.length > 0
      ? ` with parameters ${params.join(', ')}`
      : ' with no parameters');
  if (language === 'python') {
    const text = `def ${name}(${paramList}):\n${unit}pass`;
    return { text, cursorOffset: text.length, spoken };
  }
  const text = `function ${name}(${paramList}) {\n${unit}\n}`;
  const cursorOffset = text.indexOf('\n') + 1 + unit.length;
  return { text, cursorOffset, spoken };
}

/**
  * "create a variable called count set to zero" -> `const count = 0;`
  * (JS/TS) or `count = 0` (Python). "set to" also takes strings
  * ("set to hello" -> `"hello"`), true/false and numbers. With no value,
  * JS gets `let count;` and Python gets `count = None`. "create a
  * constant called …" always uses `const`. Returns undefined when the
  * request is not a variable phrase.
  */
export function generateVariable(
  request: string,
  language: CodeLanguage,
  _unit: string,
): GeneratedCode | undefined {
  let rest: string | undefined;
  let forceConst = false;
  const variableMatch = request.match(
    /^(?:create|make|add|declare|define)?\s*(?:a\s+)?(?:const\s+|let\s+|var\s+)?variable\s+(?:called\s+|named\s+)?(.+)$/,
  );
  if (variableMatch) {
    rest = variableMatch[1].trim();
  } else {
    const constMatch = request.match(
      /^(?:create|make|declare|define)?\s*(?:a\s+)?(?:constant|const)\s+(?:called\s+|named\s+)?(.+)$/,
    );
    if (constMatch) {
      rest = constMatch[1].trim();
      forceConst = true;
    }
  }
  let valueRaw: string | undefined;
  if (rest !== undefined) {
    const withValue = rest.match(/^(.*?)\s+(?:set\s+to|equals?|=)\s+(.+)$/);
    if (withValue) {
      rest = withValue[1].trim();
      valueRaw = withValue[2].trim();
    }
  } else {
    // "set count to five" / "create count to five".
    const setMatch = request.match(
      /^(?:set|create)\s+(?:variable\s+)?(.+?)\s+to\s+(.+)$/,
    );
    if (!setMatch) {
      return undefined;
    }
    rest = setMatch[1].trim();
    valueRaw = setMatch[2].trim();
  }
  if (!/^[a-z][a-z0-9 ]*$/.test(rest)) {
    return undefined;
  }
  const name = spokenNameToIdentifier(rest, language);
  if (!name) {
    return undefined;
  }
  if (valueRaw === undefined) {
    if (language === 'python') {
      const text = `${name} = None`;
      return { text, cursorOffset: text.length, spoken: `Created variable ${name}` };
    }
    // A constant needs an initialiser; without a value it starts as null.
    const text = forceConst ? `const ${name} = null;` : `let ${name};`;
    return { text, cursorOffset: text.length, spoken: `Created variable ${name}` };
  }
  const literal = spokenValueToLiteral(valueRaw, language);
  if (language === 'python') {
    const text = `${name} = ${literal}`;
    return { text, cursorOffset: text.length, spoken: `Created variable ${name} set to ${valueRaw}` };
  }
  const text = `const ${name} = ${literal};`;
  return { text, cursorOffset: text.length, spoken: `Created variable ${name} set to ${valueRaw}` };
}

/**
  * "add an if statement checking user is logged in" ->
  * `if (user.isLoggedIn) {\n  \n}` (JS/TS) or
  * `if user.is_logged_in:\n    pass` (Python), cursor inside the body.
  * Also accepts "if user is logged in" and "add an if statement if
  * count is greater than five". Returns undefined when the condition
  * cannot be translated (caller falls back to dictation).
  */
export function generateIf(
  request: string,
  language: CodeLanguage,
  unit: string,
): GeneratedCode | undefined {
  const match =
    request.match(
      /^(?:add|create|make)?\s*(?:an?\s+)?if\s+statement\s+(?:checking\s+|that\s+checks\s+|if\s+|when\s+)?(.+)$/,
    ) ?? request.match(/^(?:add|create|make)?\s*if\s+(.+)$/);
  if (!match) {
    return undefined;
  }
  const conditionRaw = match[1].trim();
  const condition = spokenConditionToCode(conditionRaw, language);
  if (condition === undefined) {
    return undefined;
  }
  const spoken = `Added an if statement checking ${conditionRaw}`;
  if (language === 'python') {
    const text = `if ${condition}:\n${unit}pass`;
    return { text, cursorOffset: text.length, spoken };
  }
  const text = `if (${condition}) {\n${unit}\n}`;
  const cursorOffset = text.indexOf('\n') + 1 + unit.length;
  return { text, cursorOffset, spoken };
}

/**
  * "add a for loop over users" -> `for (const user of users) {\n  \n}`
  * (JS/TS) or `for user in users:\n    pass` (Python), cursor inside the
  * body. "add a for loop from 0 to 10" -> a counting loop
  * (`for (let i = 0; i < 10; i++)` / `for i in range(0, 10):`), where
  * the end value is exclusive, matching both languages' conventions.
  * Returns undefined when the request is not a for-loop phrase.
  */
export function generateForLoop(
  request: string,
  language: CodeLanguage,
  unit: string,
): GeneratedCode | undefined {
  // Counting loop: "for loop from 0 to 10" / "from zero to ten".
  const rangeMatch = request.match(
    /^(?:add|create|make)?\s*(?:a\s+)?for\s+loop\s+from\s+(.+?)\s+to\s+(.+)$/,
  );
  if (rangeMatch) {
    const start = parseNumber(rangeMatch[1].trim());
    const end = parseNumber(rangeMatch[2].trim());
    if (start === undefined || end === undefined) {
      return undefined;
    }
    const spoken = `Added a for loop from ${start} to ${end}`;
    if (language === 'python') {
      const text = `for i in range(${start}, ${end}):\n${unit}pass`;
      return { text, cursorOffset: text.length, spoken };
    }
    const text = `for (let i = ${start}; i < ${end}; i++) {\n${unit}\n}`;
    const cursorOffset = text.indexOf('\n') + 1 + unit.length;
    return { text, cursorOffset, spoken };
  }

  // Collection loop: "for loop over users", "loop through users",
  // "for each user in users".
  const overMatch =
    request.match(
      /^(?:add|create|make)?\s*(?:a\s+)?(?:for\s+loop|loop)\s+(?:over|through)\s+(.+)$/,
    ) ??
    request.match(
      /^(?:add|create|make)?\s*(?:a\s+)?for\s+each\s+(?:\w+\s+)?in\s+(.+)$/,
    );
  if (!overMatch) {
    return undefined;
  }
  const collectionRaw = overMatch[1].trim();
  if (!/^[a-z][a-z0-9 ]*$/.test(collectionRaw)) {
    return undefined;
  }
  const collection = spokenNameToIdentifier(collectionRaw, language);
  const words = splitNameWords(collectionRaw);
  const item = spokenNameToIdentifier(
    singularize(words[words.length - 1]),
    language,
  );
  if (!collection || !item) {
    return undefined;
  }
  const spoken = `Added a for loop over ${collectionRaw}`;
  if (language === 'python') {
    const text = `for ${item} in ${collection}:\n${unit}pass`;
    return { text, cursorOffset: text.length, spoken };
  }
  const text = `for (const ${item} of ${collection}) {\n${unit}\n}`;
  const cursorOffset = text.indexOf('\n') + 1 + unit.length;
  return { text, cursorOffset, spoken };
}

/**
  * "add a console log saying hello" / "log hello" -> `console.log("hello");`
  * (JS/TS) or `print("hello")` (Python). "log the value of count" logs
  * the identifier instead of a string. Returns undefined when the
  * request is not a log phrase.
  */
export function generateLog(
  request: string,
  language: CodeLanguage,
  _unit: string,
): GeneratedCode | undefined {
  const match =
    request.match(
      /^(?:add\s+)?(?:a\s+)?console\s+log\s+(?:saying\s+)?(.+)$/,
    ) ??
    request.match(/^(?:add\s+)?(?:a\s+)?(?:log|print)\s+(?:saying\s+)?(.+)$/);
  if (!match) {
    return undefined;
  }
  const raw = match[1].trim();
  if (!raw) {
    return undefined;
  }
  const valueMatch = raw.match(/^(?:the\s+value\s+of|value\s+of)\s+(.+)$/);
  const call = language === 'python' ? 'print' : 'console.log';
  if (valueMatch) {
    const name = spokenNameToIdentifier(valueMatch[1], language);
    if (!name) {
      return undefined;
    }
    const text =
      language === 'python' ? `${call}(${name})` : `${call}(${name});`;
    return { text, cursorOffset: text.length, spoken: `Logged the value of ${name}` };
  }
  const text =
    language === 'python'
      ? `${call}("${escapeString(raw)}")`
      : `${call}("${escapeString(raw)}");`;
  return { text, cursorOffset: text.length, spoken: `Logged ${raw}` };
}

/**
  * "add a comment saying fix this later" -> `// fix this later`
  * (JS/TS) or `# fix this later` (Python).
  */
export function generateComment(
  request: string,
  language: CodeLanguage,
  _unit: string,
): GeneratedCode | undefined {
  const match = request.match(
    /^(?:add\s+)?(?:a\s+)?comment\s+(?:saying\s+)?(.+)$/,
  );
  if (!match) {
    return undefined;
  }
  const raw = match[1].trim();
  if (!raw) {
    return undefined;
  }
  const text = language === 'python' ? `# ${raw}` : `// ${raw}`;
  return { text, cursorOffset: text.length, spoken: `Added a comment saying ${raw}` };
}

/**
  * "return user" / "return five" -> `return user;` / `return 5;`
  * (JS/TS) or `return user` / `return 5` (Python).
  */
export function generateReturn(
  request: string,
  language: CodeLanguage,
  _unit: string,
): GeneratedCode | undefined {
  const match = request.match(/^return\s+(.+)$/);
  if (!match) {
    return undefined;
  }
  const raw = match[1].trim();
  if (!raw) {
    return undefined;
  }
  const value = spokenValueOrExpression(raw, language);
  const text = language === 'python' ? `return ${value}` : `return ${value};`;
  return { text, cursorOffset: text.length, spoken: `Returned ${raw}` };
}

/**
  * "create a class called User" -> `class User {\n  \n}` (JS/TS) or
  * `class User:\n    pass` (Python), cursor inside the body. Supports
  * "that extends Admin" and "with a constructor" (JS gets a constructor
  * block, cursor inside it).
  */
export function generateClass(
  request: string,
  language: CodeLanguage,
  unit: string,
): GeneratedCode | undefined {
  const match = request.match(
    /^(?:create|make|add|define)?\s*(?:a\s+)?class\s+(?:called\s+|named\s+)?(.+)$/,
  );
  if (!match) {
    return undefined;
  }
  let rest = match[1].trim();
  let base: string | undefined;
  const extendsMatch = rest.match(/^(.*?)\s+(?:that\s+extends|extends|extending)\s+(.+)$/);
  if (extendsMatch) {
    rest = extendsMatch[1].trim();
    base = toPascalCase(extendsMatch[2].trim());
  }
  let withConstructor = false;
  const ctorMatch = rest.match(/^(.*?)\s+with\s+(?:a\s+)?constructor$/);
  if (ctorMatch) {
    rest = ctorMatch[1].trim();
    withConstructor = true;
  }
  if (!/^[a-z][a-z0-9 ]*$/.test(rest)) {
    return undefined;
  }
  const name = toPascalCase(rest);
  if (!name) {
    return undefined;
  }
  const spoken =
    `Created class ${name}` + (base ? ` extending ${base}` : '');
  if (language === 'python') {
    const header = base ? `class ${name}(${base}):` : `class ${name}:`;
    const text = `${header}\n${unit}pass`;
    return { text, cursorOffset: text.length, spoken };
  }
  const header = base ? `class ${name} extends ${base} {` : `class ${name} {`;
  if (withConstructor) {
    const prefix = `${header}\n${unit}constructor() {\n${unit}${unit}`;
    const text = `${prefix}\n${unit}}\n}`;
    return { text, cursorOffset: prefix.length, spoken: `${spoken} with a constructor` };
  }
  const text = `${header}\n${unit}\n}`;
  const cursorOffset = text.indexOf('\n') + 1 + unit.length;
  return { text, cursorOffset, spoken };
}

/**
  * "add a while loop checking count is less than ten" ->
  * `while (count < 10) {\n  \n}` (JS/TS) or
  * `while count < 10:\n    pass` (Python), cursor inside the body.
  * Returns undefined when the condition cannot be translated.
  */
export function generateWhileLoop(
  request: string,
  language: CodeLanguage,
  unit: string,
): GeneratedCode | undefined {
  const match =
    request.match(
      /^(?:add|create|make)?\s*(?:a\s+)?while\s+loop\s+(?:checking\s+|that\s+checks\s+|if\s+|when\s+)?(.+)$/,
    ) ?? request.match(/^(?:add|create|make)?\s*while\s+(.+)$/);
  if (!match) {
    return undefined;
  }
  const conditionRaw = match[1].trim();
  const condition = spokenConditionToCode(conditionRaw, language);
  if (condition === undefined) {
    return undefined;
  }
  const spoken = `Added a while loop checking ${conditionRaw}`;
  if (language === 'python') {
    const text = `while ${condition}:\n${unit}pass`;
    return { text, cursorOffset: text.length, spoken };
  }
  const text = `while (${condition}) {\n${unit}\n}`;
  const cursorOffset = text.indexOf('\n') + 1 + unit.length;
  return { text, cursorOffset, spoken };
}

/**
  * "insert a for loop" (no collection, no range) -> a plain counting loop
  * over 0..9, cursor inside the body. For a loop over a collection or a
  * range, use generateForLoop instead.
  */
export function generateBareForLoop(
  language: CodeLanguage,
  unit: string,
): GeneratedCode {
  const spoken = 'Inserted a for loop';
  if (language === 'python') {
    const text = `for i in range(10):\n${unit}pass`;
    return { text, cursorOffset: text.length, spoken };
  }
  const text = `for (let i = 0; i < 10; i++) {\n${unit}\n}`;
  const cursorOffset = text.indexOf('\n') + 1 + unit.length;
  return { text, cursorOffset, spoken };
}

export type SnippetKind =
  | 'forLoop'
  | 'reactComponent'
  | 'function'
  | 'class'
  | 'if'
  | 'ifElse'
  | 'tryCatch';

/** One snippet a user can ask for, as spoken back by "list snippets". */
export interface SnippetInfo {
  kind: SnippetKind;
  /** Spoken name, e.g. "if statement", "try catch" / "try except". */
  label: string;
  /** Example phrase that inserts it, e.g. "insert an if statement". */
  phrase: string;
}

/**
  * Every snippet available in a language, in spoken-list order.
  * Function, class, if, if-else, for and try exist in both languages
  * (Python spells try/catch as try/except); a React component is
  * JavaScript/TypeScript only.
  */
export function listSnippets(language: CodeLanguage): SnippetInfo[] {
  const snippets: SnippetInfo[] = [
    { kind: 'function', label: 'function', phrase: 'insert a function' },
    { kind: 'class', label: 'class', phrase: 'insert a class' },
    { kind: 'if', label: 'if statement', phrase: 'insert an if statement' },
    {
      kind: 'ifElse',
      label: 'if else statement',
      phrase: 'insert an if else statement',
    },
    { kind: 'forLoop', label: 'for loop', phrase: 'insert a for loop' },
    language === 'python'
      ? { kind: 'tryCatch', label: 'try except', phrase: 'insert a try except' }
      : { kind: 'tryCatch', label: 'try catch', phrase: 'insert a try catch' },
  ];
  if (language === 'javascript') {
    snippets.push({
      kind: 'reactComponent',
      label: 'React component',
      phrase: 'insert a React component',
    });
  }
  return snippets;
}

/**
  * The spoken answer to "list snippets" for the active file's language
  * (or, with no file open, for both languages). Names every snippet,
  * gives example phrases, and says which ones can take a name.
  */
export function spokenSnippetList(language?: CodeLanguage): string {
  if (!language) {
    const labels = listSnippets('javascript')
      .map((s) => s.label)
      .join(', ');
    return (
      `Snippets: ${labels}. ` +
      'Say, for example, "insert a function", "insert an if statement" ' +
      'or "insert a try catch". Function, class and React component can ' +
      'take a name: "insert a class called user service". In Python, ' +
      'try catch is try except, and there is no React component.'
    );
  }
  const snippets = listSnippets(language);
  const labels = snippets.map((s) => s.label).join(', ');
  const langName = language === 'python' ? 'Python' : 'JavaScript';
  const tryPhrase =
    language === 'python' ? 'insert a try except' : 'insert a try catch';
  return (
    `${snippets.length} snippets for ${langName}: ${labels}. ` +
    `Say, for example, "insert a function", "insert an if statement" ` +
    `or "${tryPhrase}". Function and class` +
    (language === 'javascript' ? ' and React component' : '') +
    ' can take a name: "insert a class called user service".'
  );
}

/**
  * Deterministic snippets for "insert a …" voice commands. The caller
  * inserts `text` at the cursor the same way codegen results are
  * inserted (base indent + cursor placement). Returns undefined when the
  * kind does not exist in this language — React components are
  * JavaScript/TypeScript only — so the caller can say so instead of
  * inserting the wrong thing.
  */
export function generateSnippet(
  kind: SnippetKind,
  name: string | undefined,
  language: CodeLanguage,
  unit: string,
): GeneratedCode | undefined {
  switch (kind) {
    case 'forLoop':
      return generateBareForLoop(language, unit);
    case 'function': {
      const request = name
        ? `function ${name}`
        : 'function my function';
      return generateFunction(request, language, unit);
    }
    case 'class': {
      const request = name ? `class ${name}` : 'class my class';
      return generateClass(request, language, unit);
    }
    case 'if':
    case 'ifElse': {
      // Bare if: the condition is left empty and the cursor lands in
      // it, so the next thing dictated becomes the condition. For a
      // spoken condition ("add an if statement checking …") the
      // codegen path above already fills it in.
      const spoken =
        kind === 'if'
          ? 'Inserted an if statement. Cursor is in the condition'
          : 'Inserted an if else statement. Cursor is in the condition';
      if (language === 'python') {
        const text =
          kind === 'if'
            ? `if :\n${unit}pass`
            : `if :\n${unit}pass\nelse:\n${unit}pass`;
        return { text, cursorOffset: 'if '.length, spoken };
      }
      const text =
        kind === 'if'
          ? `if () {\n${unit}\n}`
          : `if () {\n${unit}\n} else {\n${unit}\n}`;
      return { text, cursorOffset: 'if ('.length, spoken };
    }
    case 'tryCatch': {
      if (language === 'python') {
        const text = `try:\n${unit}pass\nexcept Exception as error:\n${unit}pass`;
        return {
          text,
          cursorOffset: text.indexOf('pass') + 'pass'.length,
          spoken: 'Inserted a try except',
        };
      }
      const text = `try {\n${unit}\n} catch (error) {\n${unit}\n}`;
      const cursorOffset = text.indexOf('\n') + 1 + unit.length;
      return { text, cursorOffset, spoken: 'Inserted a try catch' };
    }
    case 'reactComponent': {
      if (language !== 'javascript') {
        return undefined;
      }
      const component = name ? toPascalCase(name) : 'MyComponent';
      if (!component) {
        return undefined;
      }
      const body = `${unit}${unit}${unit}`;
      const text =
        `function ${component}() {\n` +
        `${unit}return (\n` +
        `${unit}${unit}<div>\n` +
        `${body}\n` +
        `${unit}${unit}</div>\n` +
        `${unit});\n` +
        `}\n` +
        `\n` +
        `export default ${component};`;
      const cursorOffset = text.indexOf('<div>\n') + '<div>\n'.length + body.length;
      return {
        text,
        cursorOffset,
        spoken: `Inserted a React component called ${component}`,
      };
    }
  }
}

/**
  * Generate code for a spoken request, or `undefined` when the request
  * is not a recognised code-generation phrase. Filled in by the
  * per-construct generators below.
  */
export function generateCode(
  request: string,
  language: CodeLanguage,
  unit = '  ',
): GeneratedCode | undefined {
  return (
    generateFunction(request, language, unit) ??
    generateVariable(request, language, unit) ??
    generateClass(request, language, unit) ??
    generateIf(request, language, unit) ??
    generateForLoop(request, language, unit) ??
    generateWhileLoop(request, language, unit) ??
    generateLog(request, language, unit) ??
    generateComment(request, language, unit) ??
    generateReturn(request, language, unit)
  );
}
