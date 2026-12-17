/**
 * Vagrantfile reader voice phrases — pure TypeScript, no VS
 * Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason gradlePhrase.ts
 * exists). The parser calls this beside the nix phrases,
 * before the ask-codebase catch-all, the Hindi tables and the
 * AI explain phrases.
 *
 * Every phrase names vagrant (or the vagrant box), so
 * neighbours keep their intents: "what ports does this
 * expose" stays the docker reader, "explain this playbook"
 * stays the ansible reader, "explain this terraform" stays
 * terraform, "explain this file" stays the file summary, and
 * "explain this vagrantfile with ai" is left for the AI
 * phrases. Exact phrases only; negations are refused
 * outright. Asked in Hindi or Hinglish, the answer is spoken
 * back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this vagrantfile',
  'explain the vagrantfile',
  'explain vagrantfile',
  'explain this vagrant file',
  'explain the vagrant file',
  'explain this vagrant',
  'explain the vagrant',
  'explain vagrant',
  'describe this vagrantfile',
  'describe the vagrantfile',
  'describe this vagrant',
  'read this vagrantfile',
  'read the vagrantfile',
  'what is in this vagrantfile',
  'what does this vagrantfile do',
  'what is this vagrantfile',
  'what box does this vagrantfile use',
  'what vagrant box is this',
  'what machines does this vagrantfile define',
]);

const PORTS_EN = new Set([
  'what ports does this vagrant box forward',
  'what ports does this vagrantfile forward',
  'what ports does the vagrant box forward',
  'which ports does this vagrant box forward',
  'what ports does vagrant forward',
  'what vagrant ports are forwarded',
  'list vagrant ports',
  'list the vagrant ports',
  'show vagrant ports',
  'vagrant ports',
  'forwarded ports in this vagrantfile',
  'what forwarded ports does this vagrantfile have',
]);

const PROVISIONERS_EN = new Set([
  'what provisioners does this vagrantfile run',
  'what provisioners does this vagrant run',
  'what provisioners are in this vagrantfile',
  'list vagrant provisioners',
  'list the vagrant provisioners',
  'show vagrant provisioners',
  'vagrant provisioners',
  'what does this vagrantfile provision',
]);

const EXPLAIN_HI = new Set([
  'vagrantfile samjhao',
  'vagrant samjhao',
  'yeh vagrantfile samjhao',
  'ye vagrantfile samjhao',
  'is vagrantfile ko samjhao',
  'vagrantfile batao',
  'vagrant batao',
  'vagrantfile samjha do',
  'यह vagrantfile समझाओ',
  'vagrantfile समझाओ',
  'vagrant समझाओ',
  'यह vagrant समझाओ',
  'वैग्रेंट समझाओ',
  'यह वैग्रेंट समझाओ',
]);

const PORTS_HI = new Set([
  'vagrant ke ports batao',
  'vagrantfile ke ports batao',
  'is vagrantfile ke ports batao',
  'vagrant mein kaun se ports forward hain',
  'vagrant ke forwarded ports batao',
  'vagrant ports batao',
  'vagrant के ports बताओ',
  'इस vagrantfile के ports बताओ',
  'वैग्रेंट के ports बताओ',
]);

const PROVISIONERS_HI = new Set([
  'vagrant ke provisioners batao',
  'vagrantfile ke provisioners batao',
  'is vagrantfile ke provisioners batao',
  'vagrant mein kaun se provisioners hain',
  'vagrant provisioners batao',
  'vagrant के provisioners बताओ',
  'इस vagrantfile के provisioners बताओ',
  'वैग्रेंट के provisioners बताओ',
]);

/** Vagrant is named at all. */
const KEYWORD = /\bvagrant(?:file)?\b|वैग्रेंट/;

export function parseVagrantPhrase(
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
    (/^(?:do not|don't|dont|never)\b/.test(text) && KEYWORD.test(text)) ||
    /\bvagrant(?:file)?(?: ke| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\bvagrant (?:ports|provisioners) (?:mat|nahi|nahin) (?:batao|dikhao)\b/.test(
      text,
    ) ||
    (KEYWORD.test(text) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainVagrantfile', language: 'en' };
  }
  if (PORTS_EN.has(text)) {
    return { type: 'vagrantPorts', language: 'en' };
  }
  if (PROVISIONERS_EN.has(text)) {
    return { type: 'vagrantProvisioners', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainVagrantfile', language: 'hi' };
  }
  if (PORTS_HI.has(text)) {
    return { type: 'vagrantPorts', language: 'hi' };
  }
  if (PROVISIONERS_HI.has(text)) {
    return { type: 'vagrantProvisioners', language: 'hi' };
  }
  return undefined;
}
