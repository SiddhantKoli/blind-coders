/**
 * Dockerfile reader voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body
 * (TS2563 size limit, same reason cronPhrase.ts exists). The
 * parser calls this beside the SQL phrases, before the Hindi
 * tables and the AI explain phrases.
 *
 * Exact phrases only, and every one names the Dockerfile (or its
 * base image / exposed ports), so neighbours keep their intents:
 * "explain this query / cron / regex / function", "list env keys"
 * and "what keys are here" match nothing here. An explicit AI ask
 * ("explain this dockerfile with ai") is left for the AI phrases.
 * Negations are refused outright. Asked in Hindi or Hinglish, the
 * answer is spoken back in Hindi (language: 'hi'). Nothing here
 * ever builds or runs an image.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this dockerfile',
  'explain the dockerfile',
  'explain dockerfile',
  'explain this docker file',
  'explain the docker file',
  'what does this dockerfile do',
  'what does the dockerfile do',
  'describe this dockerfile',
  'describe the dockerfile',
  'read this dockerfile',
  'read the dockerfile',
  'what is in this dockerfile',
  "what's in this dockerfile",
  'dockerfile summary',
  'summarize this dockerfile',
  'summarise this dockerfile',
]);

const BASE_EN = new Set([
  'what base image does this use',
  'what base image does this dockerfile use',
  'which base image does this use',
  'which base image does this dockerfile use',
  'what is the base image',
  'what is the base image of this dockerfile',
  "what's the base image",
  'base image of this dockerfile',
  'what image does this dockerfile use',
  'which image does this dockerfile use',
  'what image is this based on',
  'what is this dockerfile based on',
]);

const PORTS_EN = new Set([
  'what ports does this expose',
  'what ports does this dockerfile expose',
  'which ports does this expose',
  'which ports does this dockerfile expose',
  'what port does this expose',
  'what port does this dockerfile expose',
  'what ports are exposed',
  'which ports are exposed',
  'exposed ports',
  'exposed ports in this dockerfile',
  'ports in this dockerfile',
  'what ports are in this dockerfile',
]);

const CHECK_EN = new Set([
  'check this dockerfile',
  'check the dockerfile',
  'check dockerfile',
  'check this docker file',
  'dockerfile check',
  'check this dockerfile for problems',
  'check this dockerfile for warnings',
  'any problems in this dockerfile',
  'any warnings in this dockerfile',
  'warnings in this dockerfile',
  'problems in this dockerfile',
  'is this dockerfile safe',
  'is this dockerfile ok',
  'is this dockerfile okay',
]);

const EXPLAIN_HI = new Set([
  'dockerfile samjhao',
  'is dockerfile ko samjhao',
  'yeh dockerfile samjhao',
  'ye dockerfile samjhao',
  'yeh dockerfile kya karta hai',
  'ye dockerfile kya karta hai',
  'is dockerfile ka matlab batao',
  'dockerfile batao',
  'dockerfile padho',
  'डॉकरफाइल समझाओ',
  'इस डॉकरफाइल को समझाओ',
  'यह डॉकरफाइल क्या करता है',
  'डॉकरफाइल बताओ',
  'डॉकरफाइल पढ़ो',
]);

const BASE_HI = new Set([
  'base image kya hai',
  'is dockerfile ka base image kya hai',
  'dockerfile ka base image kya hai',
  'kaunsi base image hai',
  'kaun si base image hai',
  'is dockerfile ki base image batao',
  'base image batao',
  'बेस इमेज क्या है',
  'इस डॉकरफाइल का बेस इमेज क्या है',
  'कौन सी बेस इमेज है',
]);

const PORTS_HI = new Set([
  'kaunse ports expose hain',
  'kaun se ports expose hain',
  'kaunse ports expose karta hai',
  'is dockerfile mein kaunse ports hain',
  'is dockerfile mein kaun se ports hain',
  'dockerfile ke ports batao',
  'dockerfile mein kaunse ports expose hain',
  'कौन से ports expose हैं',
  'इस डॉकरफाइल में कौन से ports हैं',
  'डॉकरफाइल के ports बताओ',
]);

const CHECK_HI = new Set([
  'dockerfile check karo',
  'is dockerfile ko check karo',
  'yeh dockerfile check karo',
  'dockerfile mein koi problem hai kya',
  'is dockerfile mein koi problem hai kya',
  'dockerfile ki warnings batao',
  'डॉकरफाइल चेक करो',
  'इस डॉकरफाइल को चेक करो',
  'डॉकरफाइल में कोई problem है क्या',
]);

const KEYWORD =
  /\bdocker ?file\b|\bbase image\b|\bports? does this\b|\bports? (?:are )?exposed\b|\bports? expose\b|डॉकरफाइल|बेस इमेज/;

export function parseDockerPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  // An explicit AI ask belongs to the AI phrases, not here.
  if (/\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // "help with dockerfile" belongs to help, not here.
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as unknown,
  // never read as the command they negate.
  if (
    /^(?:do not|don't|dont|never|nahi|nahin|mat)\b/.test(text) ||
    /\bmat (?:samjhao|batao|padho|check karo)\b/.test(text) ||
    /\b(?:docker ?file|base image|ports) (?:mat|nahi|nahin)\b/.test(text) ||
    (/डॉकरफाइल|बेस इमेज/.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainDockerfile', language: 'en' };
  }
  if (BASE_EN.has(text)) {
    return { type: 'dockerBaseImage', language: 'en' };
  }
  if (PORTS_EN.has(text)) {
    return { type: 'dockerPorts', language: 'en' };
  }
  if (CHECK_EN.has(text)) {
    return { type: 'checkDockerfile', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainDockerfile', language: 'hi' };
  }
  if (BASE_HI.has(text)) {
    return { type: 'dockerBaseImage', language: 'hi' };
  }
  if (PORTS_HI.has(text)) {
    return { type: 'dockerPorts', language: 'hi' };
  }
  if (CHECK_HI.has(text)) {
    return { type: 'checkDockerfile', language: 'hi' };
  }
  return undefined;
}
