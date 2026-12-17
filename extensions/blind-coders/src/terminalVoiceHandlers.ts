/**
 * Terminal-by-voice handlers — run a spoken command, list terminals,
 * read the last output, kill a terminal.
 *
 * Safety model (classification lives in terminalVoicePure.ts):
 * - Denylisted commands are refused outright; no confirmation can
 *   run them, and nothing is typed into any terminal.
 * - Destructive commands are read back verbatim with the reason and
 *   wait for a spoken yes (bare "yes" / "हाँ" via pendingConfirm).
 *   The proposal expires, a new proposal replaces the old, and the
 *   command is re-classified at confirm time as a second check.
 * - Safe commands run at once in the active terminal (created if
 *   none), spoken back as they start; output capture and the
 *   finished-command announcement already exist in terminalReader.ts,
 *   and "read last terminal output" reads the captured tail.
 * - Killing a terminal always asks first, naming the exact terminal;
 *   an ambiguous name is refused rather than guessed.
 */

import * as vscode from 'vscode';
import {
  classifyTerminalCommand,
  formatLastTerminalOutput,
  formatTerminalList,
  isTerminalConfirmExpired,
  resolveTerminalTarget,
} from './terminalVoicePure';
import type { TerminalReaderLike } from './terminal';
import { clearPendingConfirm, setPendingConfirm } from './pendingConfirm';

export type SpeakFn = (text: string) => Promise<void>;

type PendingTerminalVoice =
  | { kind: 'run'; command: string; proposedAt: number }
  | {
      kind: 'kill';
      terminal: vscode.Terminal;
      name: string;
      index: number;
      proposedAt: number;
    };

let pending: PendingTerminalVoice | undefined;

/** Drop any pending proposal (extension deactivation, tests). */
export function clearPendingTerminalVoice(): void {
  pending = undefined;
  clearPendingConfirm('terminalCommand');
  clearPendingConfirm('killTerminal');
}

function propose(next: PendingTerminalVoice): void {
  pending = next;
  setPendingConfirm(
    next.kind === 'run' ? 'terminalCommand' : 'killTerminal',
  );
}

function openTerminals(): vscode.Terminal[] {
  return [...(vscode.window.terminals ?? [])];
}

function activeIndex(terminals: vscode.Terminal[]): number {
  const active = vscode.window.activeTerminal;
  return active ? terminals.indexOf(active) : -1;
}

async function executeInTerminal(
  command: string,
  speak: SpeakFn,
): Promise<void> {
  const terminal =
    vscode.window.activeTerminal ??
    vscode.window.createTerminal('Blind Coders');
  terminal.show();
  terminal.sendText(command);
  await speak(
    `Running in terminal ${terminal.name}: ${command}. ` +
      'Say "read last terminal output" to hear what it prints.',
  );
}

/**
 * "run command npm test" — classify, then run / propose / refuse.
 * An empty command (bare "run command", or an empty palette box)
 * explains the phrase instead of typing nothing into a shell.
 */
export async function runTerminalCommand(
  command: string,
  speak: SpeakFn,
): Promise<void> {
  const trimmed = command.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) {
    await speak(
      'Say "run command", then the command — for example, "run command npm test".',
    );
    return;
  }
  const verdict = classifyTerminalCommand(trimmed);
  if (verdict.level === 'blocked') {
    clearPendingTerminalVoice();
    await speak(
      `I will not run that by voice: ${verdict.reason}. ` +
        `The command was: ${trimmed}. Nothing was typed into the terminal.`,
    );
    return;
  }
  if (verdict.level === 'destructive') {
    propose({ kind: 'run', command: trimmed, proposedAt: Date.now() });
    await speak(
      `That is destructive: ${verdict.reason}. ` +
        `The command is: ${trimmed}. ` +
        'Say yes to run it, or no to cancel. Nothing has run yet.',
    );
    return;
  }
  clearPendingTerminalVoice();
  await executeInTerminal(trimmed, speak);
}

/** "yes" after a destructive proposal — re-check, then run. */
export async function confirmTerminalCommand(speak: SpeakFn): Promise<void> {
  const proposal = pending;
  clearPendingTerminalVoice();
  if (!proposal || proposal.kind !== 'run') {
    await speak(
      'Nothing is waiting for a yes. Say "run command", then the command.',
    );
    return;
  }
  if (isTerminalConfirmExpired(proposal.proposedAt, Date.now())) {
    await speak(
      'That proposal has expired, so nothing ran. Ask again and say yes while it is fresh.',
    );
    return;
  }
  // Second check at the moment of execution: a denylisted command
  // must not run even if it somehow reached a proposal.
  if (classifyTerminalCommand(proposal.command).level === 'blocked') {
    await speak(
      `I will not run that by voice. Nothing was typed into the terminal.`,
    );
    return;
  }
  await executeInTerminal(proposal.command, speak);
}

/** "no" after a destructive proposal — drop it, run nothing. */
export async function cancelTerminalCommand(speak: SpeakFn): Promise<void> {
  const proposal = pending;
  clearPendingTerminalVoice();
  if (!proposal || proposal.kind !== 'run') {
    await speak('Nothing is waiting for a yes or no. Nothing ran.');
    return;
  }
  await speak(`Cancelled — ${proposal.command} will not run.`);
}

/** "list terminals" — numbered, active marked, for kill-by-number. */
export async function listTerminals(speak: SpeakFn): Promise<void> {
  const terminals = openTerminals();
  await speak(
    formatTerminalList(
      terminals.map((terminal) => terminal.name),
      activeIndex(terminals),
    ),
  );
}

/**
 * "read last terminal output" — the bounded tail of captured output,
 * whether or not it was already read. ("Read the terminal" speaks
 * only what is new; "read it all" speaks everything verbatim.)
 */
export async function readLastTerminalOutput(
  speak: SpeakFn,
  reader?: TerminalReaderLike,
): Promise<void> {
  if (!reader) {
    await speak(
      'No terminal output captured yet. Run a command in the terminal first.',
    );
    return;
  }
  await speak(formatLastTerminalOutput(reader.getLines()));
}

/**
 * "kill terminal" / "kill terminal 2" / "kill the powershell
 * terminal" — resolve the exact terminal, then always ask first:
 * anything running in it stops, and that cannot be undone.
 */
export async function killTerminal(
  target: { name?: string; index?: number },
  speak: SpeakFn,
): Promise<void> {
  const terminals = openTerminals();
  const names = terminals.map((terminal) => terminal.name);
  const resolution = resolveTerminalTarget(
    target,
    names,
    activeIndex(terminals),
  );
  if (resolution.kind === 'none') {
    await speak('No terminals are open, so there is nothing to kill.');
    return;
  }
  if (resolution.kind === 'missing') {
    await speak(
      `No terminal matches that. ${formatTerminalList(names, activeIndex(terminals))}`,
    );
    return;
  }
  if (resolution.kind === 'ambiguous') {
    await speak(
      `More than one terminal matches that name, so I will not guess. ` +
        `${formatTerminalList(names, activeIndex(terminals))}`,
    );
    return;
  }
  const terminal = terminals[resolution.index];
  propose({
    kind: 'kill',
    terminal,
    name: terminal.name,
    index: resolution.index,
    proposedAt: Date.now(),
  });
  await speak(
    `Kill terminal ${resolution.index + 1}, ${terminal.name}? ` +
      'Anything running in it will stop. ' +
      'Say yes to kill it, or no to cancel.',
  );
}

/** "yes" after a kill proposal — only if that terminal is still open. */
export async function confirmKillTerminal(speak: SpeakFn): Promise<void> {
  const proposal = pending;
  clearPendingTerminalVoice();
  if (!proposal || proposal.kind !== 'kill') {
    await speak(
      'Nothing is waiting for a yes. Say "kill terminal" and I will ask before closing one.',
    );
    return;
  }
  if (isTerminalConfirmExpired(proposal.proposedAt, Date.now())) {
    await speak(
      'That proposal has expired, so no terminal was killed. Ask again and say yes while it is fresh.',
    );
    return;
  }
  if (!openTerminals().includes(proposal.terminal)) {
    await speak(
      `Terminal ${proposal.name} is already closed, so nothing was killed.`,
    );
    return;
  }
  proposal.terminal.dispose();
  await speak(`Killed terminal ${proposal.index + 1}, ${proposal.name}.`);
}

/** "no" after a kill proposal — the terminal stays open. */
export async function cancelKillTerminal(speak: SpeakFn): Promise<void> {
  const proposal = pending;
  clearPendingTerminalVoice();
  if (!proposal || proposal.kind !== 'kill') {
    await speak('Nothing is waiting for a yes or no. No terminal was killed.');
    return;
  }
  await speak(
    `Cancelled — terminal ${proposal.index + 1}, ${proposal.name}, stays open.`,
  );
}
