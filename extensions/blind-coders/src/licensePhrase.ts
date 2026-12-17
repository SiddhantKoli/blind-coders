/**
 * License reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason coveragePhrase.ts exists).
 *
 * Every phrase must carry "license" / "licence" (or लाइसेंस), so
 * neighbours keep their intents: "project summary" stays the
 * workspace summary and "list dependencies" stays the package
 * list. Creating a license is not ours — "add a license" is left
 * alone. Negations are refused outright. Hindi/Hinglish asks
 * ("is project ka license kya hai", "license samjhao") are
 * answered in Hindi.
 */

import type { Intent } from './parser';

const KEYWORD = /\blicen[cs](?:e|es|ed)\b|लाइसेंस/;

const SUMMARY_EN = new Set([
  'what license is this project',
  'what license does this project use',
  'what licence is this project',
  'what is the license of this project',
  'what is this project licensed under',
  'what license is this',
  "what's the license",
  'what is the license',
  'explain this license',
  'explain the license',
  'explain this licence',
  'read the license',
  'read this license',
  'license summary',
  'summarize the license',
  'summarise the license',
  'what does this license allow',
  'can i use this commercially',
  'is this project open source',
]);

const DEPENDENCIES_EN = new Set([
  'what licenses do my dependencies use',
  'what licences do my dependencies use',
  'what licenses do the dependencies use',
  'what license do my dependencies use',
  'licenses of my dependencies',
  'dependency licenses',
  'list dependency licenses',
  'read dependency licenses',
  'what licenses are my dependencies under',
  'which licenses do my dependencies have',
]);

const SUMMARY_HI = new Set([
  'license batao',
  'licence batao',
  'is project ka license kya hai',
  'project ka license batao',
  'is project ka licence kya hai',
  'yeh license samjhao',
  'license samjhao',
  'is license ka matlab kya hai',
  'license padho',
  'लाइसेंस बताओ',
  'इस प्रोजेक्ट का लाइसेंस क्या है',
  'यह लाइसेंस समझाओ',
  'लाइसेंस समझाओ',
]);

const DEPENDENCIES_HI = new Set([
  'dependencies ke licenses batao',
  'meri dependencies ke licenses batao',
  'dependencies ka license kya hai',
  'meri dependencies ka license batao',
  'dependencies mein kaun se license hain',
  'dependency licenses batao',
  'डिपेंडेंसी के लाइसेंस बताओ',
  'मेरी डिपेंडेंसी के लाइसेंस बताओ',
]);

export function parseLicensePhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Two summary phrases carry no "license" word; they are exact
  // enough to stand alone and no neighbour owns them.
  if (!KEYWORD.test(text)) {
    if (text === 'can i use this commercially' || text === 'is this project open source') {
      return { type: 'licenseSummary', language: 'en' };
    }
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown, never
  // read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\blicen[cs]es? (?:mat|nahi|nahin) (?:batao|bolo|padho|samjhao)\b/.test(text) ||
    (/लाइसेंस/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }
  // Writing a license is not reading one.
  if (/^(?:add|create|generate|write|choose|pick)\b/.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }

  if (DEPENDENCIES_EN.has(text)) {
    return { type: 'dependencyLicenses', language: 'en' };
  }
  if (DEPENDENCIES_HI.has(text)) {
    return { type: 'dependencyLicenses', language: 'hi' };
  }
  if (SUMMARY_EN.has(text)) {
    return { type: 'licenseSummary', language: 'en' };
  }
  if (SUMMARY_HI.has(text)) {
    return { type: 'licenseSummary', language: 'hi' };
  }
  return undefined;
}
