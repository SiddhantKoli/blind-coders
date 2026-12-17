/**
 * Terminal-by-voice safety + formatting — pure TypeScript, no VS Code.
 *
 * "Run command …" sends a spoken string to a real shell, so every
 * command is classified before anything is typed:
 *
 * - `blocked` — the denylist. Disk wipes, formatting a drive, deleting
 *   the filesystem root / home / a whole drive, shutting the machine
 *   down, piping a download straight into a shell, encoded PowerShell.
 *   These are refused outright; a spoken "yes" can never run them.
 *   A blind user who mishears (or whose speech is misheard) must not be
 *   one confirmation away from `rm -rf /`.
 * - `destructive` — deletes, force-pushes, hard resets, kills, moves,
 *   truncating redirects, uninstalls, anything under `sudo`. The
 *   handler reads the exact command back and waits for a spoken yes.
 * - `safe` — everything else (`npm test`, `git status`, `ls`, …) runs
 *   immediately, with the command spoken back as it starts.
 *
 * Chained commands (`a && b`, `a; b`, `a | b`) take the worst level of
 * any segment, so a destructive tail cannot hide behind a safe head.
 * This is a guardrail against mishearing, not a sandbox: a determined
 * user can still type anything in the terminal themselves, and shell
 * trickery (aliases, scripts, `bash -c` with an innocent-looking
 * payload) can outrun any denylist — which is why destructive-looking
 * wrappers (`bash -c`, `powershell -command`, `eval`, `iex`) at least
 * demand confirmation, and their payloads are scanned too.
 */

export type TerminalCommandLevel = 'safe' | 'destructive' | 'blocked';

export interface TerminalCommandVerdict {
  level: TerminalCommandLevel;
  /** Spoken-friendly reason, e.g. "it deletes files". */
  reason: string;
}

/** How long a destructive proposal stays answerable by a bare "yes". */
export const TERMINAL_CONFIRM_TTL_MS = 120_000;

export function isTerminalConfirmExpired(
  proposedAt: number,
  now: number,
): boolean {
  return now - proposedAt > TERMINAL_CONFIRM_TTL_MS;
}

/** Lines "read last terminal output" speaks at most. */
export const LAST_TERMINAL_OUTPUT_MAX_LINES = 10;

const BLOCKED = (reason: string): TerminalCommandVerdict => ({
  level: 'blocked',
  reason,
});
const DESTRUCTIVE = (reason: string): TerminalCommandVerdict => ({
  level: 'destructive',
  reason,
});
const SAFE: TerminalCommandVerdict = { level: 'safe', reason: '' };

/** Targets whose recursive deletion is never allowed by voice. */
function isCatastrophicTarget(raw: string): boolean {
  const target = raw.replace(/^["']|["']$/g, '').replace(/\\/g, '/');
  return (
    target === '/' ||
    target === '/*' ||
    target === '~' ||
    target === '~/' ||
    target === '~/*' ||
    target === '$home' ||
    target === '${home}' ||
    target === '.' ||
    target === './' ||
    target === '..' ||
    target === '../' ||
    target === '*' ||
    target === '*.*' ||
    /^\$home\/?\*?$/.test(target) ||
    /^[a-z]:\/?\*?$/i.test(target) || // c: c:\ c:/* (after slash flip)
    /^\/(etc|usr|bin|sbin|boot|sys|proc|dev|var|home|root|lib|opt)(\/\*)?$/.test(
      target,
    ) ||
    /^[a-z]:\/(windows|users|program files|program files \(x86\))(\/\*)?$/i.test(
      target,
    )
  );
}

/** Split a command line into shell segments on ; && || | & and newlines. */
function segments(command: string): string[] {
  return command
    .split(/\r?\n|&&|\|\||[;|&]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Tokens of one segment, quotes stripped, lowercased for matching. */
function tokens(segment: string): string[] {
  return segment
    .split(/\s+/)
    .map((token) => token.replace(/^["']|["']$/g, '').toLowerCase())
    .filter(Boolean);
}

/**
 * The program a segment runs: basename, no `.exe`, with leading
 * `sudo` / environment assignments (`FOO=bar cmd`) peeled off.
 * Returns the remaining argument tokens too.
 */
function programOf(segment: string): {
  program: string;
  args: string[];
  elevated: boolean;
} {
  let parts = tokens(segment);
  let elevated = false;
  while (parts.length > 0) {
    const head = parts[0];
    if (head === 'sudo' || head === 'doas') {
      elevated = true;
      parts = parts.slice(1);
      // Skip sudo's own flags (sudo -u root cmd).
      while (parts.length > 0 && parts[0].startsWith('-')) {
        parts = parts.slice(parts[0] === '-u' ? 2 : 1);
      }
      continue;
    }
    if (/^[a-z_][a-z0-9_]*=/.test(head)) {
      parts = parts.slice(1);
      continue;
    }
    break;
  }
  const rawProgram = parts[0] ?? '';
  const program = rawProgram
    .split(/[\\/]/)
    .pop()!
    .replace(/\.(exe|bat|cmd|ps1|sh)$/, '');
  return { program, args: parts.slice(1), elevated };
}

function hasFlag(args: string[], ...flags: string[]): boolean {
  return args.some((arg) => flags.includes(arg));
}

/** Short-flag cluster contains a letter, e.g. `-rf` contains `r` and `f`. */
function clusterHas(args: string[], letter: string): boolean {
  return args.some(
    (arg) => /^-[a-z]+$/.test(arg) && arg.slice(1).includes(letter),
  );
}

const DELETE_PROGRAMS = new Set([
  'rm',
  'del',
  'erase',
  'rd',
  'rmdir',
  'unlink',
  'remove-item',
  'ri',
  'rimraf',
]);

function classifySegment(segment: string): TerminalCommandVerdict {
  const { program, args, elevated } = programOf(segment);
  const joined = args.join(' ');
  const targets = args.filter(
    (arg) => !arg.startsWith('-') && !/^\/[a-z]$/.test(arg),
  );

  // --- Denylist: disk / system destruction -----------------------------
  if (
    [
      'mkfs',
      'wipefs',
      'blkdiscard',
      'diskpart',
      'fdisk',
      'sfdisk',
      'parted',
      'gparted',
      'shutdown',
      'reboot',
      'halt',
      'poweroff',
      'bcdedit',
    ].includes(program) ||
    program.startsWith('mkfs.')
  ) {
    return BLOCKED(`"${program}" can wipe a disk or stop the machine`);
  }
  // Windows `format c:` — but `npm run format` / `dotnet format` are
  // formatters; only a bare `format` program is the drive formatter.
  if (program === 'format') {
    return BLOCKED('"format" erases a whole drive');
  }
  if (program === 'cipher' && /\/w/.test(joined)) {
    return BLOCKED('"cipher /w" wipes free disk space');
  }
  if (program === 'reg' && args[0] === 'delete') {
    return BLOCKED('deleting registry keys can break Windows');
  }
  if (program === 'init' && (args[0] === '0' || args[0] === '6')) {
    return BLOCKED('that stops or restarts the machine');
  }
  if (
    program === 'dd' &&
    args.some((arg) => /^of=\/dev\//.test(arg) || /^of=\\\\\.\\/.test(arg))
  ) {
    return BLOCKED('"dd" writing to a device can wipe a disk');
  }
  if (/>\s*\/dev\/(sd|nvme|hd|disk)/.test(segment.toLowerCase())) {
    return BLOCKED('writing straight to a disk device can wipe it');
  }

  // --- Denylist: encoded / download-and-run ----------------------------
  if (
    (program === 'powershell' || program === 'pwsh') &&
    args.some((arg) => /^-(e|enc|encodedcommand)$/.test(arg))
  ) {
    return BLOCKED('encoded PowerShell hides what it would run');
  }
  if (program === 'iex' || program === 'invoke-expression') {
    return BLOCKED('"Invoke-Expression" runs code sight unseen');
  }

  // --- Deletion ---------------------------------------------------------
  if (DELETE_PROGRAMS.has(program)) {
    const recursive =
      clusterHas(args, 'r') ||
      hasFlag(args, '--recursive', '-recurse', '/s', '-r');
    if (targets.some(isCatastrophicTarget)) {
      return BLOCKED(
        `it would delete ${targets.find(isCatastrophicTarget)} — far too much to risk by voice`,
      );
    }
    if (recursive && targets.length === 0) {
      return BLOCKED('a recursive delete with no clear target');
    }
    return DESTRUCTIVE(
      recursive ? 'it deletes a folder and everything in it' : 'it deletes files',
    );
  }
  if (program === 'shred') {
    return targets.some(isCatastrophicTarget)
      ? BLOCKED('it would shred a system location')
      : DESTRUCTIVE('it shreds files so they cannot be recovered');
  }
  if (program === 'truncate') {
    return DESTRUCTIVE('it truncates a file');
  }

  // --- Git history / working-tree destruction ---------------------------
  if (program === 'git') {
    if (args[0] === 'reset' && hasFlag(args, '--hard')) {
      return DESTRUCTIVE('"git reset --hard" throws away uncommitted work');
    }
    if (args[0] === 'clean' && args.some((arg) => /^-[a-z]*f/.test(arg))) {
      return DESTRUCTIVE('"git clean" deletes untracked files');
    }
    if (
      args[0] === 'push' &&
      args.some((arg) => arg === '--force' || arg === '-f' || arg.startsWith('--force-with-lease'))
    ) {
      return DESTRUCTIVE('a force push rewrites the remote branch');
    }
    if (args[0] === 'branch' && hasFlag(args, '-d')) {
      return DESTRUCTIVE('it deletes a branch');
    }
    if (
      (args[0] === 'checkout' || args[0] === 'restore') &&
      (args.includes('.') || args.includes('--')) &&
      !hasFlag(args, '--staged', '-s')
    ) {
      return DESTRUCTIVE('it throws away uncommitted changes');
    }
    if (args[0] === 'stash' && (args[1] === 'drop' || args[1] === 'clear')) {
      return DESTRUCTIVE('it deletes stashed work');
    }
  }

  // --- Processes, permissions, moves ------------------------------------
  if (
    ['kill', 'killall', 'pkill', 'taskkill', 'stop-process'].includes(program)
  ) {
    return DESTRUCTIVE('it stops a running process');
  }
  if (['chmod', 'chown', 'icacls', 'takeown', 'attrib'].includes(program)) {
    if (targets.some(isCatastrophicTarget)) {
      return BLOCKED('changing permissions on a system location');
    }
    return DESTRUCTIVE('it changes file permissions or ownership');
  }
  if (['mv', 'move', 'ren', 'rename', 'move-item'].includes(program)) {
    return DESTRUCTIVE('it moves or renames files');
  }

  // --- Uninstalls and container / cluster deletion ----------------------
  if (
    (['npm', 'yarn', 'pnpm', 'pip', 'pip3', 'apt', 'apt-get', 'winget', 'choco', 'brew'].includes(
      program,
    ) &&
      args.some((arg) =>
        ['uninstall', 'remove', 'purge', 'rm'].includes(arg),
      )) ||
    (program === 'docker' &&
      args.some((arg) => ['rm', 'rmi', 'prune'].includes(arg))) ||
    (program === 'kubectl' && args[0] === 'delete')
  ) {
    return DESTRUCTIVE('it removes installed software or resources');
  }
  if (/\bdrop\s+(table|database|schema)\b/.test(joined)) {
    return DESTRUCTIVE('it drops a database object');
  }

  if (
    (program === 'find' &&
      (hasFlag(args, '-delete') || hasFlag(args, '-exec'))) ||
    (program === 'xargs' && args.some((arg) => DELETE_PROGRAMS.has(arg)))
  ) {
    return DESTRUCTIVE('it deletes files it finds');
  }

  // --- Shell wrappers: scan the payload, at least confirm ---------------
  if (
    ['bash', 'sh', 'zsh', 'cmd', 'powershell', 'pwsh', 'eval'].includes(program)
  ) {
    // The payload after -c / /c / -command is itself a command line.
    const lowerSegment = segment.toLowerCase();
    const payload = lowerSegment.slice(
      lowerSegment.indexOf(program) + program.length,
    );
    const inner = classifyTerminalCommand(
      payload.replace(/^\s*(?:-command|-c|\/c)\s*/i, ''),
    );
    if (inner.level === 'blocked') {
      return inner;
    }
    return DESTRUCTIVE('it runs a nested shell command');
  }

  // --- Truncating redirect (`echo hi > notes.txt`, not `>>`) -----------
  if (/(^|[^>2])>\s*[^>\s]/.test(segment) && !/>\s*(\/dev\/null|nul\b)/i.test(segment)) {
    return DESTRUCTIVE('it overwrites a file with a redirect');
  }

  if (elevated) {
    return DESTRUCTIVE('it runs with administrator rights (sudo)');
  }
  return SAFE;
}

/**
 * Classify a whole spoken command line. The worst segment wins, so
 * `ls && rm -rf /` is blocked and `npm test; git reset --hard` asks.
 */
export function classifyTerminalCommand(
  command: string,
): TerminalCommandVerdict {
  const trimmed = command.trim();
  if (!trimmed) {
    return BLOCKED('there is no command to run');
  }
  const lower = trimmed.toLowerCase();
  // Fork bomb and download-piped-into-shell span segments, so they are
  // checked on the whole line before splitting.
  if (/:\s*\(\s*\)\s*\{/.test(lower) || /%0\|%0/.test(lower)) {
    return BLOCKED('that is a fork bomb — it would freeze the machine');
  }
  if (
    /\b(curl|wget|irm|invoke-restmethod|invoke-webrequest)\b[^|]*\|\s*(sudo\s+)?(sh|bash|zsh|powershell|pwsh|iex|invoke-expression)\b/.test(
      lower,
    )
  ) {
    return BLOCKED('it downloads code and runs it sight unseen');
  }
  let worst: TerminalCommandVerdict = SAFE;
  for (const segment of segments(trimmed)) {
    const verdict = classifySegment(segment);
    if (verdict.level === 'blocked') {
      return verdict;
    }
    if (verdict.level === 'destructive') {
      worst = verdict;
    }
  }
  return worst;
}

/** Spoken list of open terminals, numbered for "kill terminal 2". */
export function formatTerminalList(
  names: string[],
  activeIndex: number,
): string {
  if (names.length === 0) {
    return 'No terminals are open. Say "open terminal" to start one.';
  }
  const noun = names.length === 1 ? 'terminal' : 'terminals';
  const parts = names.map(
    (name, index) =>
      `${index + 1}, ${name || 'unnamed'}${index === activeIndex ? ', active' : ''}`,
  );
  return `${names.length} ${noun} open: ${parts.join('. ')}. Say "kill terminal" plus a number to close one.`;
}

export type TerminalTargetResolution =
  | { kind: 'found'; index: number }
  | { kind: 'ambiguous'; candidates: string[] }
  | { kind: 'missing' }
  | { kind: 'none' };

/**
 * Resolve which terminal a kill acts on: the active one when nothing
 * was spoken, a 1-based number, or an unambiguous name match. Killing
 * is destructive, so an ambiguous name is refused, never guessed.
 */
export function resolveTerminalTarget(
  spoken: { name?: string; index?: number },
  names: string[],
  activeIndex: number,
): TerminalTargetResolution {
  if (names.length === 0) {
    return { kind: 'none' };
  }
  if (spoken.index !== undefined) {
    return spoken.index >= 1 && spoken.index <= names.length
      ? { kind: 'found', index: spoken.index - 1 }
      : { kind: 'missing' };
  }
  const wanted = spoken.name?.trim().toLowerCase();
  if (!wanted) {
    return { kind: 'found', index: activeIndex >= 0 ? activeIndex : 0 };
  }
  const exact = names
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => name.toLowerCase() === wanted);
  if (exact.length === 1) {
    return { kind: 'found', index: exact[0].index };
  }
  if (exact.length > 1) {
    return { kind: 'ambiguous', candidates: exact.map(({ name }) => name) };
  }
  const partial = names
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => name.toLowerCase().includes(wanted));
  if (partial.length === 1) {
    return { kind: 'found', index: partial[0].index };
  }
  if (partial.length > 1) {
    return {
      kind: 'ambiguous',
      candidates: partial.map(({ name }) => name),
    };
  }
  return { kind: 'missing' };
}

/** The last few captured output lines, oldest first. */
export function lastTerminalOutputLines(
  lines: string[],
  max: number = LAST_TERMINAL_OUTPUT_MAX_LINES,
): string[] {
  return lines.slice(-Math.max(1, max));
}

/** Spoken form for "read last terminal output" (bounded, not a dump). */
export function formatLastTerminalOutput(lines: string[]): string {
  const last = lastTerminalOutputLines(lines);
  if (last.length === 0) {
    return 'No terminal output captured yet. Run a command in the terminal first.';
  }
  const clip = (line: string): string =>
    line.length > 300 ? `${line.slice(0, 300)}…` : line;
  const noun = last.length === 1 ? 'line' : 'lines';
  const more =
    lines.length > last.length
      ? ` Say "read it all" for the earlier ${lines.length - last.length} lines.`
      : '';
  return `Last terminal output, ${last.length} ${noun}: ${last.map(clip).join('\n')}${more}`;
}
