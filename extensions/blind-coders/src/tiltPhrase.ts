/**
 * Tiltfile reader voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason bazelPhrase.ts
 * exists). The parser calls this after the deno phrases
 * and before the ask-codebase catch-all and the AI explain
 * phrases.
 *
 * Exact phrases only. Every phrase names tilt or the
 * tiltfile, so neighbours keep their intents: "explain
 * this bazel build" stays Bazel, "explain this manifest"
 * stays Kubernetes, "explain this helm chart" stays Helm,
 * "what images does this kustomization override" stays
 * Kustomize, "explain this file" stays the file summary,
 * and "explain this tiltfile with ai" is left for the AI
 * phrases. Negations are refused outright as unknown.
 * Asked in Hindi or Hinglish, the answer is spoken back
 * in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this tiltfile',
  'explain the tiltfile',
  'explain tiltfile',
  'explain this tilt file',
  'explain the tilt file',
  'explain this tilt',
  'explain tilt',
  'describe this tiltfile',
  'describe the tiltfile',
  'read this tiltfile',
  'read the tiltfile',
  'what does this tiltfile do',
  'what is in this tiltfile',
  'what is this tiltfile',
  'tiltfile summary',
  'tilt summary',
]);

const IMAGES_EN = new Set([
  'what images does tilt build',
  'which images does tilt build',
  'what images does this tiltfile build',
  'which images does this tiltfile build',
  'what images does the tiltfile build',
  'what docker images does tilt build',
  'what does tilt build',
  'list tilt images',
  'list the tilt images',
  'show tilt images',
  'tilt images',
  'tiltfile images',
]);

const LOCAL_EN = new Set([
  'what local resources does this tiltfile define',
  'which local resources does this tiltfile define',
  'what local resources does the tiltfile define',
  'what local resources does tilt define',
  'what local resources are in this tiltfile',
  'list tilt local resources',
  'list the tilt local resources',
  'show tilt local resources',
  'tilt local resources',
  'tiltfile local resources',
]);

const EXPLAIN_HI = new Set([
  'tiltfile samjhao',
  'tilt samjhao',
  'yeh tiltfile samjhao',
  'ye tiltfile samjhao',
  'is tiltfile ko samjhao',
  'tiltfile batao',
  'tilt batao',
  'tiltfile samjha do',
  'यह tiltfile समझाओ',
  'tiltfile समझाओ',
  'tilt समझाओ',
  'tiltfile बताओ',
  'टिल्टफाइल समझाओ',
  'यह टिल्टफाइल समझाओ',
]);

const IMAGES_HI = new Set([
  'tilt images batao',
  'tilt ke images batao',
  'tiltfile ke images batao',
  'tilt kaun si images banata hai',
  'tilt images बताओ',
  'tiltfile की images बताओ',
  'tilt के images बताओ',
]);

const LOCAL_HI = new Set([
  'tilt ke local resources batao',
  'tiltfile ke local resources batao',
  'tilt local resources batao',
  'tiltfile के local resources बताओ',
  'tilt के local resources बताओ',
]);

/** Tilt or the tiltfile is named at all. */
const KEYWORD = /\btilt(?:file)?\b|टिल्ट/;

export function parseTiltPhrase(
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
  // unknown, never read as the command they negate.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      /\btilt(?:file)?\b/.test(text)) ||
    /\btilt(?:file)?(?: ke| ka| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\btilt (?:images|local resources) (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\btiltfile ke (?:images|local resources) (?:mat|nahi|nahin) (?:samjhao|batao)\b/.test(
      text,
    ) ||
    ((/tilt|टिल्ट/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'tiltExplain', language: 'en' };
  }
  if (IMAGES_EN.has(text)) {
    return { type: 'tiltImages', language: 'en' };
  }
  if (LOCAL_EN.has(text)) {
    return { type: 'tiltLocalResources', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'tiltExplain', language: 'hi' };
  }
  if (IMAGES_HI.has(text)) {
    return { type: 'tiltImages', language: 'hi' };
  }
  if (LOCAL_HI.has(text)) {
    return { type: 'tiltLocalResources', language: 'hi' };
  }
  return undefined;
}
