/**
 * Go / Rust manifest reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason semverPhrase.ts exists).
 * The parser calls this beside the semver phrases, before the
 * Hindi tables, package phrases and the AI explain phrases.
 *
 * Every phrase names its manifest — "go module", "go version",
 * "go dependencies", "cargo file", "rust dependencies" — so the
 * neighbours keep their intents: "list dependencies" stays the
 * package.json reader, "project summary" stays the workspace
 * summary, "go to definition" / "go to line 5" are untouched
 * (bare "go" claims nothing here), and "explain this go module
 * with ai" is left for the AI phrases. Negations are refused
 * outright. Asked in Hindi or Hinglish, the answer is spoken
 * back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_GO_EN = new Set([
  'explain this go module',
  'explain the go module',
  'explain this go mod',
  'explain the go mod',
  'explain go module',
  'describe this go module',
  'read this go module',
  'what is in this go module',
  'what is this go module',
  'explain this golang module',
]);

const GO_VERSION_EN = new Set([
  'what go version does this need',
  'what go version does this module need',
  'what go version is needed',
  'which go version does this need',
  'what version of go does this need',
  'what version of go is needed',
  'go version needed',
  'what go version',
]);

const GO_DEPS_EN = new Set([
  'list go dependencies',
  'show go dependencies',
  'read go dependencies',
  'what are the go dependencies',
  'list golang dependencies',
  'go dependencies',
]);

const EXPLAIN_CARGO_EN = new Set([
  'explain this cargo file',
  'explain the cargo file',
  'explain this cargo toml',
  'explain the cargo toml',
  'explain cargo file',
  'describe this cargo file',
  'read this cargo file',
  'what is in this cargo file',
  'explain this rust package',
  'explain the rust package',
]);

const CARGO_VERSION_EN = new Set([
  'what rust version does this need',
  'what rust version does this package need',
  'what rust version is needed',
  'which rust version does this need',
  'what version of rust does this need',
  'what rust edition is this',
  'what edition is this rust package',
  'rust version needed',
]);

const CARGO_DEPS_EN = new Set([
  'list rust dependencies',
  'show rust dependencies',
  'read rust dependencies',
  'what are the rust dependencies',
  'list cargo dependencies',
  'show cargo dependencies',
  'rust dependencies',
  'cargo dependencies',
]);

const EXPLAIN_GO_HI = new Set([
  'go module samjhao',
  'yeh go module samjhao',
  'ye go module samjhao',
  'is go module ko samjhao',
  'go module batao',
  'go mod samjhao',
  'गो मॉड्यूल समझाओ',
  'यह गो मॉड्यूल समझाओ',
  'गो मॉड्यूल बताओ',
]);

const GO_VERSION_HI = new Set([
  'go version kya chahiye',
  'kaunsa go version chahiye',
  'is go module ko kaunsa go version chahiye',
  'is module ko go ka kaunsa version chahiye',
  'go ka version kya chahiye',
  'गो वर्जन क्या चाहिए',
  'कौनसा गो वर्जन चाहिए',
]);

const GO_DEPS_HI = new Set([
  'go dependencies batao',
  'go dependencies dikhao',
  'go ki dependencies batao',
  'गो डिपेंडेंसी बताओ',
  'गो डिपेंडेंसीज़ बताओ',
]);

const EXPLAIN_CARGO_HI = new Set([
  'cargo file samjhao',
  'yeh cargo file samjhao',
  'ye cargo file samjhao',
  'is cargo file ko samjhao',
  'cargo file batao',
  'cargo toml samjhao',
  'rust package samjhao',
  'कार्गो फाइल समझाओ',
  'यह कार्गो फाइल समझाओ',
  'कार्गो फाइल बताओ',
]);

const CARGO_VERSION_HI = new Set([
  'rust version kya chahiye',
  'kaunsa rust version chahiye',
  'is package ko kaunsa rust version chahiye',
  'rust ka version kya chahiye',
  'rust edition kya hai',
  'रस्ट वर्जन क्या चाहिए',
  'कौनसा रस्ट वर्जन चाहिए',
]);

const CARGO_DEPS_HI = new Set([
  'rust dependencies batao',
  'rust dependencies dikhao',
  'cargo dependencies batao',
  'rust ki dependencies batao',
  'रस्ट डिपेंडेंसी बताओ',
  'रस्ट डिपेंडेंसीज़ बताओ',
  'कार्गो डिपेंडेंसी बताओ',
]);

/**
 * A manifest is named at all. Bare "go" is deliberately not a
 * keyword: "go to definition" and friends must never land here.
 */
const KEYWORD =
  /\bgo (?:module|mod|version|dependencies)\b|\bgolang\b|\bcargo\b|\brust (?:dependencies|version|edition|package)\b|गो (?:मॉड्यूल|वर्जन|डिपेंडेंसी)|कार्गो|रस्ट (?:डिपेंडेंसी|वर्जन)/;

export function parseManifestPhrase(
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
    /\b(?:go module|go mod|cargo file|cargo toml|rust package|go dependencies|rust dependencies|cargo dependencies) (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    ((/मॉड्यूल/.test(text) || /कार्गो/.test(text) || /डिपेंडेंसी/.test(text)) &&
      /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_GO_EN.has(text)) {
    return { type: 'explainGoModule', language: 'en' };
  }
  if (GO_VERSION_EN.has(text)) {
    return { type: 'goVersionNeeded', language: 'en' };
  }
  if (GO_DEPS_EN.has(text)) {
    return { type: 'listGoDependencies', language: 'en' };
  }
  if (EXPLAIN_CARGO_EN.has(text)) {
    return { type: 'explainCargoFile', language: 'en' };
  }
  if (CARGO_VERSION_EN.has(text)) {
    return { type: 'cargoVersionNeeded', language: 'en' };
  }
  if (CARGO_DEPS_EN.has(text)) {
    return { type: 'listRustDependencies', language: 'en' };
  }
  if (EXPLAIN_GO_HI.has(text)) {
    return { type: 'explainGoModule', language: 'hi' };
  }
  if (GO_VERSION_HI.has(text)) {
    return { type: 'goVersionNeeded', language: 'hi' };
  }
  if (GO_DEPS_HI.has(text)) {
    return { type: 'listGoDependencies', language: 'hi' };
  }
  if (EXPLAIN_CARGO_HI.has(text)) {
    return { type: 'explainCargoFile', language: 'hi' };
  }
  if (CARGO_VERSION_HI.has(text)) {
    return { type: 'cargoVersionNeeded', language: 'hi' };
  }
  if (CARGO_DEPS_HI.has(text)) {
    return { type: 'listRustDependencies', language: 'hi' };
  }
  return undefined;
}
