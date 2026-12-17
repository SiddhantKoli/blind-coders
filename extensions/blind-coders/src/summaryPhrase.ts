/**
 * Workspace-summary voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body: that
 * function is at TypeScript's control-flow-analysis size limit
 * (TS2563), the same reason taskPhrase.ts and snippetPhrase.ts
 * exist. The parser calls this helper beside the walkRepo phrases,
 * so precedence against neighbouring commands is unchanged. Exact
 * Hindi/Hinglish phrases live in parser.ts's tables (they ask for
 * the Hindi spoken summary); the English forms live here.
 *
 * Exact phrases only, on purpose: "summarize this file" stays the
 * file description, "repo overview" stays the repo tour, and a
 * negated "do not summarize this project" matches nothing here and
 * falls through to unknown instead of summarising anyway.
 */

import type { Intent } from './parser';

const SUMMARY_PHRASES = new Set([
  'project summary',
  'workspace summary',
  'summarize this project',
  'summarise this project',
  'summarize the project',
  'summarise the project',
  'summarize this workspace',
  'summarise this workspace',
  'summarize the workspace',
  'summarise the workspace',
  'give me a project summary',
  'give me a workspace summary',
  'give me the project summary',
  'give me the workspace summary',
  'tell me about this project',
  'tell me about the project',
  'tell me about this workspace',
  'what is this project',
  'project overview',
  'workspace overview',
  'overview of this project',
  'overview of the project',
  'overview of this workspace',
  'overview of the workspace',
  'how big is this project',
  'how big is the project',
  'how big is this workspace',
  'how many lines of code',
  'how many lines of code are there',
  'count lines of code',
  'lines of code',
]);

export function parseSummaryPhrase(text: string): Intent | undefined {
  if (SUMMARY_PHRASES.has(text)) {
    return { type: 'workspaceSummary' };
  }
  return undefined;
}
