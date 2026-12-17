/**
 * Runtime version reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason semverPhrase.ts exists).
 * The parser calls this beside the manifest phrases, before the
 * pyproject phrases, the Hindi tables, the package phrases and
 * the AI explain phrases, so the ask-codebase catch-all never
 * sees these exact phrases.
 *
 * Exact phrases only, every one carrying "node", "runtime" or
 * "python … pinned", so neighbours keep their intents: "what
 * python version does this need" stays the pyproject reader
 * (this reader's Python question is the distinct "what python
 * version is pinned", about .python-version/.tool-versions),
 * "list runtime dependencies" stays the package reader, "what
 * version is this package" and the semver range phrases are
 * untouched, and "explain this pyproject" is not claimed.
 * Negations are refused outright. Asked in Hindi or Hinglish,
 * the answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const NODE_EN = new Set([
  'what node version does this project need',
  'what node version does this need',
  'what node version does it need',
  'which node version does this project need',
  'which node version does this need',
  'what version of node does this project need',
  'what version of node does this need',
  'which version of node does this project need',
  'which version of node does this need',
  'what node version is needed',
  'which node version is needed',
  'what node version is required',
  'required node version',
  'node version needed',
  'what node version is pinned',
  'which node version is pinned',
  'what version of node is pinned',
]);

const ALL_EN = new Set([
  'what runtime versions does this project need',
  'what runtime versions does this need',
  'what runtime versions does it need',
  'which runtime versions does this project need',
  'which runtime versions does this need',
  'what runtime versions are needed',
  'which runtime versions are needed',
  'list runtime versions',
  'show runtime versions',
  'read runtime versions',
  'runtime versions',
]);

const PYTHON_PINNED_EN = new Set([
  'what python version is pinned',
  'which python version is pinned',
  'what version of python is pinned',
  'what python version is pinned in this project',
  'pinned python version',
]);

const NODE_HI = new Set([
  'node ka kaunsa version chahiye',
  'is project ko node ka kaunsa version chahiye',
  'kaunsa node version chahiye',
  'node version kya chahiye',
  'node version batao',
  'node ka version batao',
  'इस project को node का कौन सा version चाहिए',
  'इस project को node का कौनसा version चाहिए',
  'node का कौनसा version चाहिए',
  'node का कौन सा version चाहिए',
  'कौनसा node version चाहिए',
  'node version क्या चाहिए',
  'node का version बताओ',
]);

const ALL_HI = new Set([
  'runtime versions batao',
  'runtime versions dikhao',
  'is project ko kaun se runtime versions chahiye',
  'kaun se runtime versions chahiye',
  'saare runtime versions batao',
  'runtime versions बताओ',
  'इस project को कौन से runtime versions चाहिए',
  'कौन से runtime versions चाहिए',
  'सारे runtime versions बताओ',
]);

const PYTHON_PINNED_HI = new Set([
  'python ka kaunsa version pin hai',
  'kaunsa python version pin hai',
  'python version pin batao',
  'python का कौनसा version pin है',
  'कौनसा python version pin है',
  'python version pin बताओ',
]);

const KEYWORD = /\bnode\b|\bruntime\b|\bpython\b/;

export function parseRuntimePhrase(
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
    /\b(?:node version|runtime versions|python version|node|runtime|python) (?:mat|nahi|nahin) (?:batao|dikhao)\b/.test(
      text,
    ) ||
    ((/node/.test(text) || /runtime/.test(text) || /python/.test(text)) &&
      /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (NODE_EN.has(text)) {
    return { type: 'nodeVersionNeeded', language: 'en' };
  }
  if (ALL_EN.has(text)) {
    return { type: 'runtimeVersionsNeeded', language: 'en' };
  }
  if (PYTHON_PINNED_EN.has(text)) {
    return { type: 'pinnedPythonVersion', language: 'en' };
  }
  if (NODE_HI.has(text)) {
    return { type: 'nodeVersionNeeded', language: 'hi' };
  }
  if (ALL_HI.has(text)) {
    return { type: 'runtimeVersionsNeeded', language: 'hi' };
  }
  if (PYTHON_PINNED_HI.has(text)) {
    return { type: 'pinnedPythonVersion', language: 'hi' };
  }
  return undefined;
}
