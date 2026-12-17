/**
 * Terminal and panel voice phrases — pure TypeScript, no VS Code dependency.
 * Kept out of parser.ts's parseVoiceCommand body: that function
 * is at TypeScript's control-flow-analysis size limit (TS2563),
 * and growing it inline cascades implicit-any errors across the
 * extension (the same reason taskPhrase.ts exists). The parser
 * calls this helper at the same point the phrases used to sit
 * inline, so precedence against neighbouring commands is
 * unchanged.
 */

import { isPlaceholderArg, parseNumber } from './parserHelpers';
import type { Intent } from './parser';

export function parseTerminalPhrase(text: string, raw: string): Intent | undefined {
  // --- Terminal / panels (before "open …", so "open terminal" wins) -----
  if (
    text === 'open terminal' ||
    text === 'show terminal' ||
    text === 'go to terminal' ||
    text === 'toggle terminal'
  ) {
    return { type: 'showTerminal' };
  }
  // Terminal by voice: list, last output, kill (always confirmed by
  // the handler), and run a spoken command. "Run command …" keeps the
  // rest verbatim — the handler classifies it (denylist / destructive
  // confirm / safe) before typing anything into a shell. Reserved
  // objects ("run tests in the terminal") stay with the run/test
  // intents below instead of becoming a shell command called "tests".
  if (
    text === 'list terminals' ||
    text === 'show terminals' ||
    text === 'what terminals are open' ||
    text === 'which terminals are open' ||
    text === 'how many terminals are open' ||
    text === 'how many terminals'
  ) {
    return { type: 'listTerminals' };
  }
  if (
    text === 'read last terminal output' ||
    text === 'read the last terminal output' ||
    text === 'read last output' ||
    text === 'read the last output' ||
    text === 'last terminal output' ||
    text === 'what was the last output' ||
    text === 'what was the last terminal output'
  ) {
    return { type: 'readLastTerminalOutput' };
  }
  if (
    text === 'confirm terminal command' ||
    text === 'yes run it'
  ) {
    return { type: 'confirmTerminalCommand' };
  }
  if (
    text === 'cancel terminal command' ||
    text === "don't run it" ||
    text === 'do not run it'
  ) {
    return { type: 'cancelTerminalCommand' };
  }
  if (text === 'confirm kill terminal' || text === 'yes kill it') {
    return { type: 'confirmKillTerminal' };
  }
  if (
    text === 'cancel kill terminal' ||
    text === "don't kill it" ||
    text === 'do not kill it'
  ) {
    return { type: 'cancelKillTerminal' };
  }
  if (
    text === 'kill terminal' ||
    text === 'kill the terminal' ||
    text === 'close terminal' ||
    text === 'close the terminal'
  ) {
    return { type: 'killTerminal' };
  }
  const killNamedTerminalMatch =
    text.match(/^(?:kill|close)\s+(?:the\s+)?terminal\s+(?:named\s+|called\s+)?(.+)$/) ||
    text.match(/^(?:kill|close)\s+(?:the\s+)?(.+?)\s+terminal$/);
  if (killNamedTerminalMatch) {
    const target = killNamedTerminalMatch[1].trim();
    const index = parseNumber(target);
    if (index !== undefined && index >= 1) {
      return { type: 'killTerminal', index };
    }
    if (target && !isPlaceholderArg(target)) {
      return { type: 'killTerminal', name: target };
    }
    return { type: 'unknown', raw };
  }
  if (
    text === 'run command' ||
    text === 'run a command' ||
    text === 'run in terminal' ||
    text === 'run in the terminal'
  ) {
    return { type: 'runTerminalCommand', command: '' };
  }
  const runTerminalMatch =
    text.match(
      /^(?:run|execute)\s+(?:the\s+)?command\s+(.+)$/,
    ) ||
    text.match(/^run\s+(?:in\s+)?(?:the\s+)?terminal\s+(.+)$/) ||
    text.match(/^terminal\s+command\s+(.+)$/) ||
    text.match(/^run\s+(.+?)\s+in\s+(?:the\s+)?terminal$/);
  if (runTerminalMatch) {
    const command = runTerminalMatch[1].trim();
    const reserved = [
      'tests',
      'the tests',
      'test',
      'this',
      'it',
      'this file',
      'the file',
      'build',
    ];
    if (command && !reserved.includes(command) && !isPlaceholderArg(command)) {
      return { type: 'runTerminalCommand', command };
    }
    if (reserved.includes(command)) {
      // "run tests in the terminal" — fall through to run/test below.
    } else {
      return { type: 'unknown', raw };
    }
  }
  if (
    text === 'toggle sidebar' ||
    text === 'hide sidebar' ||
    text === 'show sidebar' ||
    text === 'toggle file explorer' ||
    text === 'show file explorer'
  ) {
    return { type: 'toggleSidebar' };
  }
  if (
    text === 'toggle panel' ||
    text === 'hide panel' ||
    text === 'show panel' ||
    text === 'toggle bottom panel'
  ) {
    return { type: 'togglePanel' };
  }
  return undefined;
}
