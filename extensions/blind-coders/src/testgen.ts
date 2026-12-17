/**
 * Voice test generation — pure TypeScript, no VS Code dependency, no
 * network, no LLM, no API key.
 *
 * Turns the function under the cursor into a test file sketch: the
 * function name and parameter list are read from its source, and
 * deterministic templates (same style as the dictation templates in
 * codegen.ts) produce the test file — node:test for JavaScript /
 * TypeScript, pytest for Python. The generated file is a *sketch*:
 * each assertion carries a TODO with the sample inputs, because the
 * expected value cannot be known from the signature alone. The caller
 * says so aloud and never pretends the values were verified.
 *
 * The Muse-enhanced path lives in museExplain.ts
 * (`requestMuseTests`); this module only builds the deterministic
 * sketch and the file naming both paths share.
 */

import type { CodeLanguage } from './codegen';

/** Name, parameters and shape of one function, read from its source. */
export interface FunctionSignature {
  name: string;
  params: string[];
  isAsync: boolean;
  /** True for `name(...) {` inside a class or object literal. */
  isMethod: boolean;
  /** Class the method belongs to, when it can be read from the source. */
  className?: string;
}

/** A generated test file: where it goes, its text, and what to say. */
export interface GeneratedTest {
  /** File name only, e.g. `auth.test.js` — same folder as the source. */
  fileName: string;
  /** Full test file text, lines separated by `\n`. */
  text: string;
  /** Number of test cases in the file. */
  testCount: number;
  /** Short spoken summary, e.g. "Generated a test sketch for login". */
  spoken: string;
}

/**
 * Test file name for a source file: `auth.js` -> `auth.test.js`,
 * `auth.ts` -> `auth.test.ts`, `math.py` -> `test_math.py`
 * (pytest discovers `test_*.py`).
 */
export function testFileNameFor(sourceFileName: string): string {
  const base = sourceFileName.split(/[\\/]/).pop() ?? sourceFileName;
  if (/\.py$/i.test(base)) {
    return `test_${base.replace(/\.py$/i, '')}.py`;
  }
  const match = base.match(/^(.*)\.(js|jsx|ts|tsx)$/i);
  if (match) {
    return `${match[1]}.test.${match[2].toLowerCase()}`;
  }
  return `${base}.test.js`;
}

function splitParams(raw: string): string[] {
  return raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      // Strip defaults (`count = 0`), rest (`...args`), types
      // (`count: number`) and Python annotations (`count: int = 0`).
      const noDefault = p.split('=')[0].trim();
      const noRest = noDefault.replace(/^\.\.\./, '');
      return noRest.split(':')[0].trim();
    })
    .filter((p) => /^[A-Za-z_$][\w$]*$/.test(p));
}

const JS_SIGNATURES: RegExp[] = [
  // `async function login(user) {` / `function login(user) {`
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/,
  // `const login = async (user) => {` / `let login = (user) => {`
  /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?\(([^)]*)\)\s*=>/,
  // `const login = async user => {` (single unparenthesised parameter)
  /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/,
  // `async login(user) {` / `login(user) {` (method, inside a class)
  /^(?:public\s+|private\s+|protected\s+|static\s+)?(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/,
];

const PY_SIGNATURE = /^(?:async\s+)?def\s+([A-Za-z_][\w]*)\s*\(([^)]*)\)\s*(?:->[^:]*)?:/;

/**
 * Read a function's signature from its source text. The first line
 * holds the signature in practice; up to three lines are scanned so a
 * signature split across lines still parses. Returns `undefined`
 * when no recognised signature is found (the caller then says so
 * instead of generating tests for the wrong thing).
 */
export function parseFunctionSignature(
  code: string,
  language: CodeLanguage,
): FunctionSignature | undefined {
  const lines = code.split('\n').slice(0, 3);
  const head = lines.join(' ').replace(/\s+/g, ' ').trim();
  if (language === 'python') {
    // Strip leading decorators (`@property`, `@app.route('/x')`):
    // the symbol range can start on the decorator line.
    const undecorated = head.replace(/^(?:@[\w.]+(?:\([^)]*\))?\s+)+/, '');
    const match = undecorated.match(PY_SIGNATURE);
    if (!match) {
      return undefined;
    }
    const rawParams = splitParams(match[2]);
    const isMethod = rawParams[0] === 'self' || rawParams[0] === 'cls';
    const params = rawParams.filter((p) => p !== 'self' && p !== 'cls');
    return {
      name: match[1],
      params,
      isAsync: /^async\s+def/.test(undecorated),
      isMethod,
    };
  }
  for (const pattern of JS_SIGNATURES) {
    const match = head.match(pattern);
    if (!match) {
      continue;
    }
    const isMethod = pattern === JS_SIGNATURES[3];
    // `if (x) {`, `for (;;) {` etc. match the method shape but are
    // control flow, not functions to generate tests for.
    if (
      isMethod &&
      /^(if|for|while|switch|catch|return|function|else|do|with)$/.test(match[1])
    ) {
      return undefined;
    }
    // Class methods have no `function` keyword and no `=`; the
    // method pattern is last, so a plain `function` declaration
    // never falls through to it. `async` can sit before `function`,
    // before the parameter list, or before a method name, so check
    // the whole signature head.
    const params = splitParams(match[2] ?? '');
    return {
      name: match[1],
      params,
      isAsync: /\basync\b/.test(head),
      isMethod,
    };
  }
  return undefined;
}

/**
 * Find the enclosing `class <Name>` above a method, scanning the
 * source lines before the method's line. Returns `undefined` when
 * there is none (a free function, or a class the scan cannot see).
 */
export function enclosingClassName(
  lines: string[],
  methodLineIndex: number,
): string | undefined {
  for (let i = methodLineIndex - 1; i >= 0; i--) {
    const match = lines[i].match(/^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/);
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

/** A sample literal for one parameter, guessed from its name. */
export function sampleValueForParam(param: string, language: CodeLanguage): string {
  const name = param.toLowerCase();
  if (/^(is|has|should|can|will|did)[a-z]/i.test(param) || /flag|enabled|disabled|active|visible|checked|valid|ready|open$/.test(name)) {
    return language === 'python' ? 'True' : 'true';
  }
  if (/list|array|items|values|data|collection|entries|rows|users|names|numbers/.test(name)) {
    return '[1, 2]';
  }
  if (/name|title|text|message|label|path|url|email|query|key|code$|word|sentence|greeting/.test(name)) {
    return language === 'python' ? "'example'" : '"example"';
  }
  if (/obj|object|options|config|settings|record|user$|item$|entry$|input$/.test(name)) {
    return '{}';
  }
  // Numbers (count, total, age, price, ...) and anything unrecognised:
  // `1` is a usable sample for both.
  return '1';
}

/** The "edge" sample for a parameter: zero / empty / false. */
export function edgeValueForParam(param: string, language: CodeLanguage): string {
  const name = param.toLowerCase();
  if (/^(is|has|should|can|will|did)[a-z]/i.test(param) || /flag|enabled|disabled|active|visible|checked|valid|ready|open$/.test(name)) {
    return language === 'python' ? 'False' : 'false';
  }
  if (/list|array|items|values|data|collection|entries|rows|users|names|numbers/.test(name)) {
    return '[]';
  }
  if (/name|title|text|message|label|path|url|email|query|key|code$|word|sentence|greeting/.test(name)) {
    return language === 'python' ? "''" : '""';
  }
  if (/obj|object|options|config|settings|record|user$|item$|entry$|input$/.test(name)) {
    return '{}';
  }
  return '0';
}

function callArgs(params: string[], sample: (p: string) => string): string {
  return params.map(sample).join(', ');
}

/**
 * Generate the deterministic test sketch for a function. Three cases:
 * typical inputs (with a TODO for the expected value), edge inputs
 * (zero / empty / false, also with a TODO), and a does-not-throw
 * check on the typical inputs. Async functions are awaited; methods
 * are called on a no-argument instance of their class with a TODO
 * when the constructor may need arguments.
 */
export function generateTests(
  signature: FunctionSignature,
  sourceFileName: string,
  language: CodeLanguage,
  _unit = '  ',
): GeneratedTest {
  const { name, params, isAsync } = signature;
  const fileName = testFileNameFor(sourceFileName);
  const moduleBase = (sourceFileName.split(/[\\/]/).pop() ?? sourceFileName).replace(/\.(js|jsx|ts|tsx|py)$/i, '');
  const sample = (p: string): string => sampleValueForParam(p, language);
  const edge = (p: string): string => edgeValueForParam(p, language);
  const typical = callArgs(params, sample);
  const edgeArgs = callArgs(params, edge);
  const awaitPrefix = isAsync ? 'await ' : '';
  const asyncPrefix = isAsync ? 'async ' : '';

  if (language === 'python') {
    const call = signature.isMethod && signature.className
      ? `${signature.className}().${name}`
      : name;
    const instanceNote = signature.isMethod && signature.className
      ? `# TODO: pass constructor arguments to ${signature.className}() if it needs any.\n`
      : '';
    const imported = signature.isMethod && signature.className
      ? signature.className
      : name;
    // A hyphenated module name is not a valid import identifier.
    const importLine = /^[A-Za-z_]\w*$/.test(moduleBase)
      ? `from ${moduleBase} import ${imported}`
      : `import importlib.util as _ilu\n` +
        `_spec = _ilu.spec_from_file_location('source_module', '${moduleBase}.py')\n` +
        `_mod = _ilu.module_from_spec(_spec)\n` +
        `_spec.loader.exec_module(_mod)\n` +
        `${imported} = _mod.${imported}`;
    // Async functions need pytest-asyncio to run; say so at the top
    // rather than generating tests that fail for an unclear reason.
    const asyncNote = isAsync
      ? '# Async tests below need pytest-asyncio: pip install pytest-asyncio\n\n\n'
      : '';
    const defPrefix = isAsync ? 'async def' : 'def';
    const text =
      `${importLine}\n` +
      `\n` +
      `\n` +
      `${asyncNote}` +
      `${defPrefix} test_${name}_returns_expected_result():\n` +
      `    # TODO: replace 0 with the value ${call}(${typical}) should return.\n` +
      `    assert ${awaitPrefix}${call}(${typical}) == 0\n` +
      `\n` +
      `\n` +
      `${defPrefix} test_${name}_handles_empty_input():\n` +
      `    # TODO: replace 0 with the value ${call}(${edgeArgs}) should return.\n` +
      `    assert ${awaitPrefix}${call}(${edgeArgs}) == 0\n` +
      `\n` +
      `\n` +
      `${defPrefix} test_${name}_does_not_raise():\n` +
      `${instanceNote}` +
      `    ${awaitPrefix}${call}(${typical})\n`;
    return {
      fileName,
      text,
      testCount: 3,
      spoken: `Generated a test sketch for ${name} in ${fileName}: 3 cases. Fill in the expected values marked TODO, then run the tests.`,
    };
  }

  const importLine = signature.isMethod && signature.className
    ? `import { ${signature.className} } from './${moduleBase}.js';`
    : `import { ${name} } from './${moduleBase}.js';`;
  const call = signature.isMethod && signature.className
    ? `new ${signature.className}().${name}`
    : name;
  const instanceNote = signature.isMethod && signature.className
    ? `  // TODO: pass constructor arguments to new ${signature.className}() if it needs any.\n`
    : '';
  const doesNotThrow = isAsync
    ? `  await assert.doesNotReject(${call}(${typical}));\n`
    : `  assert.doesNotThrow(() => ${call}(${typical}));\n`;
  const text =
    `import test from 'node:test';\n` +
    `import assert from 'node:assert/strict';\n` +
    `${importLine}\n` +
    `\n` +
    `test('${name} returns the expected result', ${asyncPrefix}() => {\n` +
    `  // TODO: replace 0 with the value ${call}(${typical}) should return.\n` +
    `  assert.equal(${awaitPrefix}${call}(${typical}), 0);\n` +
    `});\n` +
    `\n` +
    `test('${name} handles empty input', ${asyncPrefix}() => {\n` +
    `  // TODO: replace 0 with the value ${call}(${edgeArgs}) should return.\n` +
    `  assert.equal(${awaitPrefix}${call}(${edgeArgs}), 0);\n` +
    `});\n` +
    `\n` +
    `test('${name} does not throw on sample input', ${asyncPrefix}() => {\n` +
    `${instanceNote}` +
    `${doesNotThrow}` +
    `});\n`;
  return {
    fileName,
    text,
    testCount: 3,
    spoken: `Generated a test sketch for ${name} in ${fileName}: 3 cases. Fill in the expected values marked TODO, then run the tests.`,
  };
}
