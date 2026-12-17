/**
 * Nix flake / shell reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's parseVoiceCommand
 * body (TS2563 size limit, same reason terraformPhrase.ts
 * exists). The parser calls this before the ask-codebase
 * catch-all and the AI explain phrases, so "explain this flake"
 * and "what packages does this shell provide" are the static
 * reader, never a codebase question.
 *
 * Exact phrases only. Every phrase carries "flake", "nix", or
 * the exact shell-packages ask, so neighbours keep their
 * intents: "explain this file", "list dependencies" and "list
 * packages" (package voice), "explain this terraform" and
 * "explain this flake with ai" match nothing here. Negations
 * are refused outright as unknown, never read as the command
 * they negate. Hindi and Hinglish asks are answered in Hindi
 * (Devanagari).
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this flake',
  'explain the flake',
  'explain flake',
  'explain this nix flake',
  'explain the nix flake',
  'explain nix flake',
  'describe this flake',
  'read this flake',
  'flake summary',
  'what does this flake do',
  'what is in this flake',
  'explain this nix',
  'explain nix',
  'explain this nix file',
  'describe this nix shell',
  'explain this nix shell',
]);

const SHELL_EN = new Set([
  'what packages does this shell provide',
  'what packages does the shell provide',
  'what packages does this nix shell provide',
  'which packages does this shell provide',
  'what packages are in this shell',
  'what packages are in the shell',
  'list shell packages',
  'list nix shell packages',
  'list packages in this shell',
  'shell packages',
  'nix shell packages',
  'what does this shell provide',
]);

const INPUTS_EN = new Set([
  'list flake inputs',
  'list the flake inputs',
  'show flake inputs',
  'flake inputs',
  'what inputs does this flake have',
  'which inputs does this flake have',
  'list inputs of this flake',
  'what are the flake inputs',
]);

const EXPLAIN_HI = new Set([
  'flake samjhao',
  'ye flake samjhao',
  'yeh flake samjhao',
  'is flake ko samjhao',
  'nix flake samjhao',
  'nix samjhao',
  'flake mein kya hai',
  'flake me kya hai',
  'यह nix flake समझाओ',
  'यह flake समझाओ',
  'ये flake समझाओ',
  'flake समझाओ',
  'nix समझाओ',
  'इस flake को समझाओ',
  'flake में क्या है',
]);

const SHELL_HI = new Set([
  'shell ke packages batao',
  'shell packages batao',
  'nix shell ke packages batao',
  'is shell mein kaun se packages hain',
  'shell mein kaun se packages hain',
  'shell के packages बताओ',
  'nix shell के packages बताओ',
  'इस shell में कौन से packages हैं',
]);

const INPUTS_HI = new Set([
  'flake inputs batao',
  'flake ke inputs batao',
  'kaun se flake inputs hain',
  'flake inputs बताओ',
  'flake के inputs बताओ',
  'कौन से flake inputs हैं',
]);

const KEYWORD =
  /flake|nix|shell ke packages|shell packages|shell provide|packages are in (?:this|the) shell|packages in this shell|shell mein kaun se packages|shell के packages|shell में कौन से packages/;

export function parseNixPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  if (!KEYWORD.test(text)) {
    return undefined;
  }
  if (/^help\b/.test(text)) {
    return undefined;
  }
  // Negations first, in all spellings: refused as unknown, never
  // read as the command they negate.
  if (
    /^(?:do not|don't|dont|never)\b/.test(text) ||
    /\bmat\b/.test(text) ||
    /मत/.test(text)
  ) {
    return { type: 'unknown', raw };
  }
  if (EXPLAIN_EN.has(text)) {
    return { type: 'nixExplain', language: 'en' };
  }
  if (SHELL_EN.has(text)) {
    return { type: 'nixShellPackages', language: 'en' };
  }
  if (INPUTS_EN.has(text)) {
    return { type: 'nixFlakeInputs', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'nixExplain', language: 'hi' };
  }
  if (SHELL_HI.has(text)) {
    return { type: 'nixShellPackages', language: 'hi' };
  }
  if (INPUTS_HI.has(text)) {
    return { type: 'nixFlakeInputs', language: 'hi' };
  }
  return undefined;
}
