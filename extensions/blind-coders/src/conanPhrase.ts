/**
 * Conan + vcpkg reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * cmakePhrase.ts exists). The parser calls this beside the
 * cmake phrases, before the ask-codebase catch-all, the
 * Hindi tables, package phrases and the AI explain phrases.
 *
 * Every phrase names conan / conanfile / vcpkg, so
 * neighbours keep their intents: "explain this cmake" and
 * "what targets does this cmake have" stay the cmake
 * reader, "list dependencies" stays package.json, "explain
 * this file" stays the file summary, and "explain this
 * conanfile with ai" is left for the AI phrases. Negations
 * are refused outright. Asked in Hindi or Hinglish, the
 * answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_CONAN_EN = new Set([
  'explain this conanfile',
  'explain the conanfile',
  'explain conanfile',
  'explain this conan file',
  'explain this conan',
  'explain conan',
  'explain this conanfile txt',
  'explain this conanfile py',
  'describe this conanfile',
  'describe the conanfile',
  'describe this conan',
  'read this conanfile',
  'read the conanfile',
  'what is in this conanfile',
  'what is in this conan file',
  'what does this conanfile do',
  'what is this conanfile',
]);

const LIST_CONAN_EN = new Set([
  'list conan dependencies',
  'list the conan dependencies',
  'show conan dependencies',
  'show the conan dependencies',
  'what are the conan dependencies',
  'conan dependencies',
  'list dependencies in this conanfile',
  'list conanfile dependencies',
  'what does this conanfile require',
  'what conan packages does this need',
]);

const EXPLAIN_VCPKG_EN = new Set([
  'explain this vcpkg manifest',
  'explain the vcpkg manifest',
  'explain vcpkg manifest',
  'explain this vcpkg',
  'explain the vcpkg',
  'explain vcpkg',
  'explain this vcpkg file',
  'explain this vcpkg json',
  'describe this vcpkg manifest',
  'describe this vcpkg',
  'read this vcpkg manifest',
  'read the vcpkg manifest',
  'what is in this vcpkg manifest',
  'what is in this vcpkg',
  'what does this vcpkg manifest do',
  'what is this vcpkg manifest',
]);

const EXPLAIN_CONAN_HI = new Set([
  'conanfile samjhao',
  'conan samjhao',
  'yeh conanfile samjhao',
  'ye conanfile samjhao',
  'is conanfile ko samjhao',
  'conanfile batao',
  'conan batao',
  'conanfile samjha do',
  'यह conanfile समझाओ',
  'conanfile समझाओ',
  'यह conan समझाओ',
  'conan समझाओ',
  'कोनन समझाओ',
  'यह कोनन समझाओ',
  'कोनन बताओ',
]);

const LIST_CONAN_HI = new Set([
  'conan dependencies batao',
  'conan ki dependencies batao',
  'conanfile ki dependencies batao',
  'is conanfile ki dependencies batao',
  'conan ke packages batao',
  'conan dependencies बताओ',
  'conan की dependencies बताओ',
  'conanfile की dependencies बताओ',
  'कोनन की dependencies बताओ',
]);

const EXPLAIN_VCPKG_HI = new Set([
  'vcpkg samjhao',
  'vcpkg manifest samjhao',
  'yeh vcpkg samjhao',
  'ye vcpkg samjhao',
  'is vcpkg ko samjhao',
  'vcpkg batao',
  'vcpkg manifest batao',
  'vcpkg samjha do',
  'यह vcpkg समझाओ',
  'vcpkg समझाओ',
  'यह vcpkg manifest समझाओ',
  'vcpkg manifest समझाओ',
  'vcpkg बताओ',
]);

/** Conan or vcpkg is named at all. */
const KEYWORD = /\bconan(?:file)?\b|\bvcpkg\b|कोनन/;

export function parseConanPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\b(?:conan|conanfile|vcpkg)\b/.test(text)) ||
    /\b(?:conan|conanfile|vcpkg)(?: manifest)?(?: ke| ka| ki| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bconan dependencies (?:mat|nahi|nahin) (?:batao|dikhao)\b/.test(text) ||
    ((/conan|vcpkg|कोनन/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_CONAN_EN.has(text)) {
    return { type: 'explainConanfile', language: 'en' };
  }
  if (LIST_CONAN_EN.has(text)) {
    return { type: 'listConanDependencies', language: 'en' };
  }
  if (EXPLAIN_VCPKG_EN.has(text)) {
    return { type: 'explainVcpkgManifest', language: 'en' };
  }
  if (EXPLAIN_CONAN_HI.has(text)) {
    return { type: 'explainConanfile', language: 'hi' };
  }
  if (LIST_CONAN_HI.has(text)) {
    return { type: 'listConanDependencies', language: 'hi' };
  }
  if (EXPLAIN_VCPKG_HI.has(text)) {
    return { type: 'explainVcpkgManifest', language: 'hi' };
  }
  return undefined;
}
