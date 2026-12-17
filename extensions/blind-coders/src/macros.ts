/**
  * User-defined voice commands (macros) — pure TypeScript, no VS Code
  * dependency, so it is unit-testable with plain node (see
  * src/test/macros.test.ts).
  *
  * A macro is a spoken phrase plus a sequence of steps. Each step runs one
  * EXISTING command — an extension command (blindCoders.*) or a safe
  * built-in workbench command — optionally with fixed arguments. Macros
  * never run arbitrary shell text, never eval anything, and never touch
  * the network: the only free-text step is
  * `workbench.action.terminal.sendSequence`, whose text is fixed when the
  * macro is saved, exactly as the user taught it.
  *
  * Guardrails (enforced here, not just in the UI):
  * - A macro is at most MAX_MACRO_STEPS steps.
  * - Every step's command must be on the allowlist below; unknown commands
  *   are refused, so a hand-edited settings.json cannot smuggle in a
  *   command the extension never meant to expose.
  * - A taught phrase must not shadow a built-in command intent: the phrase
  *   is run through the real parser, and anything that already parses to
  *   a built-in intent is refused (e.g. "save" or "open file auth").
  * - Steps that need an argument (commit message, branch, file name, ...)
  *   must carry a non-empty one; steps that take none must not carry one.
  *
  * Persistence lives in VS Code settings (`blindCoders.macros`, see
  * package.json); commands.ts owns reading/writing that setting and this
  * module owns everything that can be decided from the data alone.
  */

import { normalizeTranscript, parseVoiceCommand } from './parser';

/** One step of a macro: an existing command, optionally with fixed args. */
export interface MacroAction {
  command: string;
  /** Shorthand string (the single argument) or an object of arguments. */
  args?: string | Record<string, unknown>;
}

/** A user-taught voice command: a phrase plus the steps it runs. */
export interface Macro {
  phrase: string;
  actions: MacroAction[];
}

/** Hard cap on steps per macro, so a taught phrase can never run away. */
export const MAX_MACRO_STEPS = 10;

/** Longest free-text argument a macro step may carry (commit messages, ...). */
export const MAX_ARG_LENGTH = 500;

/** The single argument a command takes, when it takes exactly one. */
export type MacroArgKey = 'message' | 'branch' | 'name' | 'text';

interface AllowlistEntry {
  /** Spoken names for this step, used by the teach flows. */
  spokenNames: string[];
  /** Short spoken label, used for progress ("shipping it: committing…"). */
  label: string;
  /** The single argument this command needs, if any. */
  argKey?: MacroArgKey;
  /** Human-readable description of one step, for readback. */
  describe: (args: Record<string, unknown>) => string;
}

/**
  * Every command a macro may run. Anything not on this list is refused,
  * even if it is typed into settings.json by hand.
  *
  * Session control (start/stop listening, translation, voice clone) and
  * the macro commands themselves are deliberately absent: a macro that
  * starts listening, or teaches another macro, would be a confusing loop.
  */
export const MACRO_COMMANDS: Record<string, AllowlistEntry> = {
  'blindCoders.gitCommit': {
    spokenNames: ['commit', 'git commit'],
    label: 'committing',
    argKey: 'message',
    describe: (args) => `commit with message "${String(args.message ?? '')}"`,
  },
  'blindCoders.gitPush': {
    spokenNames: ['push', 'git push'],
    label: 'pushing',
    describe: () => 'push',
  },
  'blindCoders.gitStatus': {
    spokenNames: ['git status', 'show changes'],
    label: 'checking git status',
    describe: () => 'check git status',
  },
  'blindCoders.gitBranch': {
    spokenNames: ['what branch', 'show branch'],
    label: 'checking the branch',
    describe: () => 'say what branch I am on',
  },
  'blindCoders.gitCheckout': {
    spokenNames: ['checkout', 'switch branch', 'switch to branch'],
    label: 'switching branch',
    argKey: 'branch',
    describe: (args) => `switch to branch ${String(args.branch ?? '')}`,
  },
  'blindCoders.openFile': {
    spokenNames: ['open file', 'open'],
    label: 'opening the file',
    argKey: 'name',
    describe: (args) => `open ${String(args.name ?? '')}`,
  },
  'blindCoders.runTests': {
    spokenNames: ['run tests', 'run the tests', 'test'],
    label: 'running tests',
    describe: () => 'run tests',
  },
  'blindCoders.build': {
    spokenNames: ['build', 'build project'],
    label: 'building',
    describe: () => 'build',
  },
  'blindCoders.run': {
    spokenNames: ['run', 'run this'],
    label: 'running',
    describe: () => 'run',
  },
  'blindCoders.readSelection': {
    spokenNames: ['read selection'],
    label: 'reading the selection',
    describe: () => 'read the selection',
  },
  'blindCoders.whereAmI': {
    spokenNames: ['where am i'],
    label: 'saying where you are',
    describe: () => 'say where I am',
  },
  'blindCoders.spellWord': {
    spokenNames: ['spell this word', 'spell word'],
    label: 'spelling the word',
    describe: () => 'spell this word',
  },
  'blindCoders.readCharacters': {
    spokenNames: ['read character by character', 'spell it out'],
    label: 'spelling character by character',
    describe: () => 'read character by character',
  },
  'blindCoders.whatIsSelected': {
    spokenNames: ['what is selected'],
    label: 'describing the selection',
    describe: () => 'say what is selected',
  },
  'blindCoders.readErrors': {
    spokenNames: ['read errors', 'read problems'],
    label: 'reading problems',
    describe: () => 'read the problems',
  },
  'blindCoders.readTerminal': {
    spokenNames: ['read terminal'],
    label: 'reading the terminal',
    describe: () => 'read the terminal',
  },
  'blindCoders.readTerminalAll': {
    spokenNames: ['read all terminal output', 'read it all'],
    label: 'reading all terminal output',
    describe: () => 'read all terminal output',
  },
  'blindCoders.setBreakpoint': {
    spokenNames: ['set breakpoint'],
    label: 'setting a breakpoint',
    describe: () => 'set a breakpoint',
  },
  'blindCoders.removeBreakpoint': {
    spokenNames: ['remove breakpoint'],
    label: 'removing the breakpoint',
    describe: () => 'remove the breakpoint',
  },
  'blindCoders.listBreakpoints': {
    spokenNames: ['list breakpoints'],
    label: 'listing breakpoints',
    describe: () => 'list breakpoints',
  },
  'blindCoders.startDebugging': {
    spokenNames: ['start debugging'],
    label: 'starting debugging',
    describe: () => 'start debugging',
  },
  'blindCoders.stopDebugging': {
    spokenNames: ['stop debugging'],
    label: 'stopping debugging',
    describe: () => 'stop debugging',
  },
  'blindCoders.stepOver': {
    spokenNames: ['step over'],
    label: 'stepping over',
    describe: () => 'step over',
  },
  'blindCoders.stepInto': {
    spokenNames: ['step into'],
    label: 'stepping into',
    describe: () => 'step into',
  },
  'blindCoders.stepOut': {
    spokenNames: ['step out'],
    label: 'stepping out',
    describe: () => 'step out',
  },
  'blindCoders.continueDebugging': {
    spokenNames: ['continue debugging', 'continue'],
    label: 'continuing debugging',
    describe: () => 'continue debugging',
  },
  'blindCoders.evaluateVariable': {
    spokenNames: ['evaluate', 'what is the value of'],
    label: 'evaluating',
    argKey: 'name',
    describe: (args) => `evaluate ${String(args.name ?? '')}`,
  },
  'workbench.action.files.save': {
    spokenNames: ['save', 'save file'],
    label: 'saving',
    describe: () => 'save the file',
  },
  'workbench.action.closeActiveEditor': {
    spokenNames: ['close', 'close file'],
    label: 'closing',
    describe: () => 'close the file',
  },
  'workbench.action.terminal.toggleTerminal': {
    spokenNames: ['show terminal', 'open terminal', 'toggle terminal'],
    label: 'opening the terminal',
    describe: () => 'show the terminal',
  },
  'workbench.action.toggleSidebarVisibility': {
    spokenNames: ['toggle sidebar'],
    label: 'toggling the sidebar',
    describe: () => 'toggle the sidebar',
  },
  'workbench.action.togglePanel': {
    spokenNames: ['toggle panel'],
    label: 'toggling the panel',
    describe: () => 'toggle the panel',
  },
  'workbench.action.tasks.test': {
    spokenNames: ['run test task'],
    label: 'running the test task',
    describe: () => 'run the test task',
  },
  'workbench.action.tasks.build': {
    spokenNames: ['run build task'],
    label: 'running the build task',
    describe: () => 'run the build task',
  },
  'workbench.action.terminal.sendSequence': {
    spokenNames: ['send to terminal'],
    label: 'sending to the terminal',
    argKey: 'text',
    describe: (args) => `send "${String(args.text ?? '')}" to the terminal`,
  },
};

/** Every command ID a macro step may use. */
export const MACRO_COMMAND_IDS = Object.keys(MACRO_COMMANDS);

/**
 * Allowlist lookup that cannot be fooled by Object.prototype keys:
 * a hand-edited macro naming "constructor" or "toString" must be
 * refused, not resolved to an inherited function with no argKey
 * (which previously validated as a no-argument step).
 */
export function macroCommandEntry(command: string): AllowlistEntry | undefined {
  return Object.prototype.hasOwnProperty.call(MACRO_COMMANDS, command)
    ? MACRO_COMMANDS[command]
    : undefined;
}

/** Longest phrase a macro may be taught/imported with. */
export const MAX_MACRO_PHRASE_LENGTH = 120;

/** Normalize a macro phrase the same way transcripts are normalized. */
export function normalizeMacroPhrase(phrase: string): string {
  return normalizeTranscript(phrase);
}

/**
  * Normalize a step's args to a plain object keyed by the command's single
  * argument name. A bare string is shorthand for that argument
  * (e.g. `{ command: "blindCoders.gitCommit", args: "fix bug" }`).
  * Returns undefined when the args cannot be understood.
  */
export function normalizeActionArgs(
  command: string,
  args: MacroAction['args'],
): Record<string, unknown> | undefined {
  const entry = macroCommandEntry(command);
  if (!entry) {
    return undefined;
  }
  if (args === undefined) {
    return {};
  }
  if (typeof args === 'string') {
    if (!entry.argKey) {
      return undefined;
    }
    return { [entry.argKey]: args };
  }
  if (typeof args === 'object' && args !== null && !Array.isArray(args)) {
    return { ...args };
  }
  return undefined;
}

export type ValidationResult = { ok: true } | { ok: false; error: string };

function fail(error: string): ValidationResult {
  return { ok: false, error };
}

/** Validate one macro step against the allowlist and its argument rules. */
export function validateMacroAction(action: unknown): ValidationResult {
  if (typeof action !== 'object' || action === null || Array.isArray(action)) {
    return fail('a step must be an object with a command');
  }
  const { command, args } = action as MacroAction;
  if (typeof command !== 'string' || !command) {
    return fail('a step needs a command name');
  }
  const entry = macroCommandEntry(command);
  if (!entry) {
    return fail(`"${command}" is not a command a macro can run`);
  }
  const normalized = normalizeActionArgs(command, args);
  if (normalized === undefined) {
    return fail(`the arguments for "${command}" are not valid`);
  }
  if (entry.argKey) {
    const value = normalized[entry.argKey];
    if (typeof value !== 'string' || !value.trim()) {
      return fail(`"${command}" needs a ${entry.argKey}`);
    }
    if (value.length > MAX_ARG_LENGTH) {
      return fail(`the ${entry.argKey} for "${command}" is too long`);
    }
    // No other arguments besides the one this command takes.
    const extra = Object.keys(normalized).filter((k) => k !== entry.argKey);
    if (extra.length > 0) {
      return fail(`"${command}" only takes a ${entry.argKey}`);
    }
  } else if (Object.keys(normalized).length > 0) {
    return fail(`"${command}" takes no arguments`);
  }
  return { ok: true };
}

/** Validate a whole macro: phrase, step count, and every step. */
export function validateMacro(macro: unknown): ValidationResult {
  if (typeof macro !== 'object' || macro === null || Array.isArray(macro)) {
    return fail('a macro must be an object with a phrase and actions');
  }
  const { phrase, actions } = macro as Macro;
  if (typeof phrase !== 'string' || !normalizeMacroPhrase(phrase)) {
    return fail('a macro needs a phrase to trigger it');
  }
  if (phrase.length > MAX_MACRO_PHRASE_LENGTH) {
    return fail(`a macro phrase can be at most ${MAX_MACRO_PHRASE_LENGTH} characters`);
  }
  if (!Array.isArray(actions) || actions.length === 0) {
    return fail('a macro needs at least one step');
  }
  if (actions.length > MAX_MACRO_STEPS) {
    return fail(
      `a macro can have at most ${MAX_MACRO_STEPS} steps, this one has ${actions.length}`,
    );
  }
  for (let i = 0; i < actions.length; i++) {
    const step = validateMacroAction(actions[i]);
    if (!step.ok) {
      return fail(`step ${i + 1}: ${step.error}`);
    }
  }
  return { ok: true };
}

/**
  * Why a phrase cannot be taught, or undefined when it can. A phrase
  * collides when the real parser already understands it as a built-in
  * command — taught phrases must never shadow built-ins.
  */
export function findMacroCollision(phrase: string): string | undefined {
  const normalized = normalizeMacroPhrase(phrase);
  if (!normalized) {
    return 'the phrase is empty';
  }
  const intent = parseVoiceCommand(normalized);
  if (intent.type !== 'unknown') {
    return `"${normalized}" already means "${intent.type}"`;
  }
  return undefined;
}

/** Find a macro whose phrase matches this transcript (exact, normalized). */
export function matchMacro(transcript: string, macros: Macro[]): Macro | undefined {
  const normalized = normalizeMacroPhrase(transcript);
  if (!normalized) {
    return undefined;
  }
  return macros.find((m) => normalizeMacroPhrase(m.phrase) === normalized);
}

/** Find a macro by phrase, or undefined. */
export function findMacro(phrase: string, macros: Macro[]): Macro | undefined {
  return matchMacro(phrase, macros);
}

/** Human-readable description of one step, for readback. */
export function describeMacroAction(action: MacroAction): string {
  const entry = macroCommandEntry(action.command);
  if (!entry) {
    return action.command;
  }
  const args = normalizeActionArgs(action.command, action.args) ?? {};
  return entry.describe(args);
}

/** Human-readable description of a whole macro, for readback. */
export function describeMacro(macro: Macro): string {
  return macro.actions.map(describeMacroAction).join(' then ');
}

/** Spoken progress label for one step ("committing", "pushing", ...). */
export function macroActionLabel(action: MacroAction): string {
  const entry = macroCommandEntry(action.command);
  if (!entry) {
    return action.command;
  }
  const args = normalizeActionArgs(action.command, action.args) ?? {};
  const argValue =
    entry.argKey && typeof args[entry.argKey] === 'string'
      ? ` ${String(args[entry.argKey])}`
      : '';
  return `${entry.label}${argValue}`;
}

/** Spoken list of the steps a macro can be taught, for "list actions". */
export function listAvailableActions(): string {
  // Primary name per command, in allowlist order.
  const primary = MACRO_COMMAND_IDS.map(
    (id) => MACRO_COMMANDS[id].spokenNames[0],
  );
  return primary.join(', ');
}

export type SpokenActionResult =
  | { kind: 'action'; action: MacroAction }
  | {
      kind: 'needsArg';
      command: string;
      argKey: MacroArgKey;
      prompt: string;
    }
  | { kind: 'unknown' };

/**
  * Turn one spoken step ("commit with message fix bug", "push", "open file
  * notes.md") into a macro action. Steps that need an argument the user
  * did not give yet come back as `needsArg` with the question to ask.
  */
export function parseSpokenAction(text: string): SpokenActionResult {
  const normalized = normalizeTranscript(text);
  if (!normalized) {
    return { kind: 'unknown' };
  }

  // Exact spoken names first, longest first, so "open terminal" is a
  // terminal step (not "open file terminal") and "read all terminal
  // output" wins over "read terminal". A bare name for a step that needs
  // an argument ("commit", "open file") comes back as `needsArg` with
  // the question to ask next.
  const names: { name: string; command: string }[] = [];
  for (const command of MACRO_COMMAND_IDS) {
    for (const name of MACRO_COMMANDS[command].spokenNames) {
      names.push({ name, command });
    }
  }
  names.sort((a, b) => b.name.length - a.name.length);
  for (const { name, command } of names) {
    if (normalized === name) {
      const entry = macroCommandEntry(command)!;
      if (entry.argKey) {
        const prompt =
          entry.argKey === 'message'
            ? 'What commit message?'
            : entry.argKey === 'branch'
              ? 'Which branch?'
              : entry.argKey === 'name'
                ? 'Which file?'
                : 'What should I send?';
        return { kind: 'needsArg', command, argKey: entry.argKey, prompt };
      }
      return { kind: 'action', action: { command } };
    }
  }

  // Parameterized forms ("commit with message fix bug", "open notes.md").
  const commitWithMessage = normalized.match(/^commit(?: with message)? (.+)$/);
  if (commitWithMessage) {
    return {
      kind: 'action',
      action: {
        command: 'blindCoders.gitCommit',
        args: { message: commitWithMessage[1].trim() },
      },
    };
  }
  const checkout = normalized.match(
    /^(?:checkout|switch)(?: to)?(?: branch)? (.+)$/,
  );
  if (checkout) {
    return {
      kind: 'action',
      action: {
        command: 'blindCoders.gitCheckout',
        args: { branch: checkout[1].replace(/\s+branch$/, '').trim() },
      },
    };
  }
  const open = normalized.match(/^open(?: file)? (.+)$/);
  if (open) {
    return {
      kind: 'action',
      action: {
        command: 'blindCoders.openFile',
        args: { name: open[1].trim() },
      },
    };
  }
  const evaluate = normalized.match(
    /^(?:evaluate|what is the value of) (.+)$/,
  );
  if (evaluate) {
    return {
      kind: 'action',
      action: {
        command: 'blindCoders.evaluateVariable',
        args: { name: evaluate[1].trim() },
      },
    };
  }
  const send = normalized.match(/^send (.+) to (?:the )?terminal$/);
  if (send) {
    return {
      kind: 'action',
      action: {
        command: 'workbench.action.terminal.sendSequence',
        args: { text: send[1].trim() },
      },
    };
  }
  return { kind: 'unknown' };
}

/**
  * Turn a spoken step list ("commit with message fix bug then push",
  * "run tests and build") into macro actions. Steps are split on
  * "then" / "and" — inside a commit message, prefer "then" as the
  * separator, since "and" inside the message would split it.
  */
export function parseSpokenActions(
  text: string,
): { actions: MacroAction[] } | { error: string } {
  const parts = text
    .split(/\s+(?:then|and)\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { error: 'no steps given' };
  }
  const actions: MacroAction[] = [];
  for (const part of parts) {
    const parsed = parseSpokenAction(part);
    if (parsed.kind === 'action') {
      actions.push(parsed.action);
    } else if (parsed.kind === 'needsArg') {
      return {
        error: `"${part}" needs more detail — say it with the detail, for example "commit with message fix bug"`,
      };
    } else {
      return { error: `I don't know a step called "${part}"` };
    }
  }
  return { actions };
}

/**
  * Guided teach flow ("teach me a command"): a small state machine driven
  * by one voice command at a time. It owns no VS Code API — the caller
  * supplies speech and persistence — so the same code runs live and in
  * tests. While a session is active, the caller routes every transcript
  * to `handle` instead of the parser.
  */
export interface TeachCallbacks {
  speak: (text: string) => Promise<void>;
  getMacros: () => Macro[];
  saveMacro: (macro: Macro) => Promise<void>;
}

type TeachStep = 'phrase' | 'actions';

export class TeachSession {
  active = false;
  private step: TeachStep = 'phrase';
  private phrase = '';
  private actions: MacroAction[] = [];
  private pendingArg:
    | { command: string; argKey: MacroArgKey; prompt: string }
    | undefined;

  constructor(private callbacks: TeachCallbacks) {}

  /** Start (or restart) a teach session. */
  async start(): Promise<void> {
    this.active = true;
    this.step = 'phrase';
    this.phrase = '';
    this.actions = [];
    this.pendingArg = undefined;
    await this.callbacks.speak(
      'What phrase should trigger it? Say the phrase — for example, ship it. Say cancel to stop.',
    );
  }

  /** Handle one transcript while teaching. Returns true when consumed. */
  async handle(transcript: string): Promise<boolean> {
    if (!this.active) {
      return false;
    }
    const text = normalizeTranscript(transcript);
    if (text === 'cancel' || text === 'stop' || text === 'never mind') {
      this.active = false;
      await this.callbacks.speak('Cancelled — nothing was saved.');
      return true;
    }

    if (this.step === 'phrase') {
      if (!text) {
        await this.callbacks.speak(
          'I did not hear a phrase. Say the phrase, or say cancel.',
        );
        return true;
      }
      const collision = findMacroCollision(text);
      if (collision) {
        await this.callbacks.speak(
          `I can't teach that: ${collision}. Pick a different phrase, or say cancel.`,
        );
        return true;
      }
      if (findMacro(text, this.callbacks.getMacros())) {
        await this.callbacks.speak(
          `You already have a command called "${text}". Say "forget my command ${text}" first, or pick a different phrase.`,
        );
        return true;
      }
      this.phrase = text;
      this.step = 'actions';
      await this.callbacks.speak(
        `When you say "${this.phrase}", what should I do? Name one step at a time — say "list actions" to hear the steps I know, or "done" when finished.`,
      );
      return true;
    }

    // Step: actions. A pending argument (e.g. a commit message) takes
    // the next transcript verbatim, so its case and wording survive.
    if (this.pendingArg) {
      const value = transcript.trim().replace(/[.!?]+$/, '');
      if (!value) {
        await this.callbacks.speak(
          `${this.pendingArg.prompt} Or say cancel.`,
        );
        return true;
      }
      if (value.length > MAX_ARG_LENGTH) {
        await this.callbacks.speak(
          `That is too long — at most ${MAX_ARG_LENGTH} characters. ${this.pendingArg.prompt} Or say cancel.`,
        );
        return true;
      }
      const { command, argKey } = this.pendingArg;
      this.pendingArg = undefined;
      this.actions.push({ command, args: { [argKey]: value } });
      await this.callbacks.speak(
        `Added ${macroActionLabel(this.actions[this.actions.length - 1])}. Anything else, or say done.`,
      );
      return true;
    }

    if (text === 'done' || text === 'finished' || text === "that's all") {
      if (this.actions.length === 0) {
        await this.callbacks.speak(
          'No steps yet — name a step, or say cancel.',
        );
        return true;
      }
      const macro: Macro = { phrase: this.phrase, actions: this.actions };
      const validation = validateMacro(macro);
      if (!validation.ok) {
        await this.callbacks.speak(
          `I can't save that: ${validation.error}. Name the steps again, or say cancel.`,
        );
        this.actions = [];
        return true;
      }
      this.active = false;
      await this.callbacks.saveMacro(macro);
      await this.callbacks.speak(
        `Saved. When you say "${macro.phrase}", I will ${describeMacro(macro)}.`,
      );
      return true;
    }

    if (text === 'list actions') {
      await this.callbacks.speak(
        `I know these steps: ${listAvailableActions()}. Name one, or say done.`,
      );
      return true;
    }

    const parsed = parseSpokenAction(text);
    if (parsed.kind === 'unknown') {
      await this.callbacks.speak(
        `I don't know a step called "${text}". Say "list actions" to hear the steps I know.`,
      );
      return true;
    }
    if (parsed.kind === 'needsArg') {
      if (this.actions.length >= MAX_MACRO_STEPS) {
        await this.callbacks.speak(
          `That's already ${MAX_MACRO_STEPS} steps, the most a command can have. Say done to save it.`,
        );
        return true;
      }
      this.pendingArg = parsed;
      await this.callbacks.speak(parsed.prompt);
      return true;
    }
    if (this.actions.length >= MAX_MACRO_STEPS) {
      await this.callbacks.speak(
        `That's already ${MAX_MACRO_STEPS} steps, the most a command can have. Say done to save it.`,
      );
      return true;
    }
    this.actions.push(parsed.action);
    await this.callbacks.speak(
      `Added ${macroActionLabel(parsed.action)}. Anything else, or say done.`,
    );
    return true;
  }
}
