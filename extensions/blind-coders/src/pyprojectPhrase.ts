/**
 * Pyproject reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason semverPhrase.ts exists). The
 * parser calls this beside the semver phrases, before the Hindi
 * tables, the package phrases and the AI explain phrases.
 *
 * Exact phrases only, every one carrying "pyproject", "python" or
 * "requirements", so neighbours keep their intents: bare "list
 * dependencies" and "list scripts" stay with the npm package
 * voice, "project summary" stays with the workspace summary, and
 * "explain this pyproject with ai" is left for the AI phrases.
 * Negations are refused outright. Asked in Hindi or Hinglish, the
 * answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this pyproject',
  'explain the pyproject',
  'explain pyproject',
  'explain this pyproject toml',
  'explain the pyproject toml',
  'what is in this pyproject',
  'what is in the pyproject',
  'read this pyproject',
  'read the pyproject',
  'describe this pyproject',
  'describe the pyproject',
  'explain this python project',
  'describe this python project',
  'python project summary',
  'explain this requirements file',
  'explain the requirements file',
  'explain this setup cfg',
]);

const VERSION_EN = new Set([
  'what python version does this need',
  'what python version does this project need',
  'which python version does this need',
  'which python version does this project need',
  'what version of python does this need',
  'what version of python does this project need',
  'what python version is required',
  'which python version is required',
  'required python version',
  'python version needed',
  'what python version does it need',
]);

const DEPENDENCIES_EN = new Set([
  'list python dependencies',
  'show python dependencies',
  'read python dependencies',
  'what are the python dependencies',
  'what python dependencies do i have',
  'python dependencies',
  'list dependencies in pyproject',
  'list dependencies in the pyproject',
  'list pyproject dependencies',
  'show pyproject dependencies',
  'list requirements',
  'show requirements',
  'read requirements',
  'what is in requirements txt',
]);

const EXPLAIN_HI = new Set([
  'pyproject samjhao',
  'yeh pyproject samjhao',
  'ye pyproject samjhao',
  'is pyproject ko samjhao',
  'pyproject batao',
  'python project samjhao',
  'yeh python project samjhao',
  'pyproject समझाओ',
  'यह pyproject समझाओ',
  'इस pyproject को समझाओ',
  'python project समझाओ',
]);

const VERSION_HI = new Set([
  'python ka kaunsa version chahiye',
  'kaunsa python version chahiye',
  'is project ko python ka kaunsa version chahiye',
  'is project ko kaunsa python version chahiye',
  'python version kitna chahiye',
  'python का कौनसा version चाहिए',
  'कौनसा python version चाहिए',
  'इस project को python का कौनसा version चाहिए',
]);

const DEPENDENCIES_HI = new Set([
  'python dependencies batao',
  'python ki dependencies batao',
  'python dependencies dikhao',
  'python dependencies list karo',
  'pyproject ki dependencies batao',
  'python dependencies बताओ',
  'python की dependencies बताओ',
  'python डिपेंडेंसी बताओ',
]);

const KEYWORD = /\bpyproject\b|\bpython\b|\brequirements\b|\bsetup cfg\b/;

export function parsePyprojectPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\b(?:pyproject|python|dependencies) (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    ((/pyproject/.test(text) || /python/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainPyproject', language: 'en' };
  }
  if (VERSION_EN.has(text)) {
    return { type: 'pythonVersionNeeded', language: 'en' };
  }
  if (DEPENDENCIES_EN.has(text)) {
    return { type: 'listPythonDependencies', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainPyproject', language: 'hi' };
  }
  if (VERSION_HI.has(text)) {
    return { type: 'pythonVersionNeeded', language: 'hi' };
  }
  if (DEPENDENCIES_HI.has(text)) {
    return { type: 'listPythonDependencies', language: 'hi' };
  }
  return undefined;
}
