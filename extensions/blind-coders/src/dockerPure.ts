/**
 * Dockerfile reader — pure TypeScript, no VS Code dependency.
 *
 * Parses a Dockerfile statically (nothing is built or run) and
 * speaks its shape: stages and base images, workdir, exposed
 * ports, env key NAMES, user, copies, entrypoint/cmd — plus a
 * capped warning check (unpinned base, root user, apt-get hygiene,
 * cache-busting copy order, secret-looking names, shell-form CMD).
 *
 * HARD RULE, same as envPure.ts: ENV and ARG values are never
 * spoken. The parser keeps only key names; the one exception is a
 * non-secret-looking global ARG default, kept solely so a base
 * image like node:${NODE_VERSION} can be resolved and spoken as
 * node:20. A secret-looking ARG/ENV name keeps no value anywhere
 * in these types, and secret-looking values inside CMD/ENTRYPOINT
 * or copy URLs are redacted before any string is built. RUN text
 * is reduced to boolean flags (apt-get? cleanup? dependency
 * install?) and never stored, so a token in a RUN line cannot leak
 * into speech either.
 */

export type DockerLanguage = 'en' | 'hi';

export interface DockerCopy {
  /** Source paths/URLs (credentials redacted), as written. */
  sources: string[];
  destination: string;
  /** Stage name or image from --from=, when present. */
  fromStage?: string;
  /** True for ADD, false for COPY. */
  add: boolean;
  line: number;
}

export interface DockerCommand {
  /** 'exec' for the JSON-array form, 'shell' for the string form. */
  form: 'exec' | 'shell';
  /** Spoken text, secret-looking values already redacted. */
  text: string;
  line: number;
}

export interface DockerArg {
  name: string;
  line: number;
  hasDefault: boolean;
  secretLooking: boolean;
  /**
   * Default value, ONLY for a global (pre-FROM) ARG whose name is
   * not secret-looking — kept to resolve ${VAR} in a base image.
   * Stage ARG defaults and secret-looking defaults are discarded.
   */
  defaultValue?: string;
}

export interface DockerRun {
  line: number;
  aptGet: boolean;
  aptInstall: boolean;
  aptCleanup: boolean;
  noInstallRecommends: boolean;
  dependencyInstall: boolean;
}

export interface DockerStage {
  /** Stage name from AS, lower-cased as Docker treats it. */
  name?: string;
  /** Base image as spoken (digest shortened, global ARGs resolved). */
  baseImage: string;
  /** Tag after the last path segment, when the image carries one. */
  baseTag?: string;
  /** True when pinned with @sha256:… */
  baseDigest: boolean;
  /** Previous stage this stage builds FROM, when it is one. */
  baseStage?: string;
  platform?: string;
  line: number;
  workdir?: string;
  user?: string;
  userLine?: number;
  exposedPorts: string[];
  /** ENV key names only — values are discarded while parsing. */
  envKeys: string[];
  /** Where each env key was set, for warning line numbers. */
  envEntries: Array<{ key: string; line: number }>;
  args: DockerArg[];
  copies: DockerCopy[];
  runs: DockerRun[];
  entrypoint?: DockerCommand;
  cmd?: DockerCommand;
  volumes: string[];
  healthcheck: boolean;
}

export interface ParsedDockerfile {
  stages: DockerStage[];
  /** ARG instructions before the first FROM. */
  globalArgs: DockerArg[];
  instructionCount: number;
  /** Instruction words Docker does not know (likely typos). */
  unknownInstructions: Array<{ word: string; line: number }>;
}

export type DockerWarningKind =
  | 'secretName'
  | 'rootUser'
  | 'noTag'
  | 'latestTag'
  | 'aptHygiene'
  | 'broadCopy'
  | 'shellCommand';

export interface DockerWarning {
  kind: DockerWarningKind;
  line: number;
  /** Stage label for the warning, when it belongs to one stage. */
  stage?: string;
  /** Secret-looking key name (name only, never a value). */
  name?: string;
  /** 'ARG' or 'ENV' for secretName warnings. */
  nameKind?: 'ARG' | 'ENV';
  image?: string;
  /** aptHygiene: which of cleanup / recommends are missing. */
  missingCleanup?: boolean;
  missingRecommends?: boolean;
  /** broadCopy: line of the dependency install it invalidates. */
  installLine?: number;
  /** shellCommand: 'CMD' or 'ENTRYPOINT'. */
  commandKind?: 'CMD' | 'ENTRYPOINT';
  /** rootUser: true when USER root/0 is written, false when absent. */
  explicitRoot?: boolean;
}

/** Stages named in full before the rest are only counted. */
export const DOCKER_STAGE_CAP = 6;
/** Env/arg key names named per stage before the rest are counted. */
export const DOCKER_KEY_CAP = 12;
/** Copies summarised per stage before the rest are counted. */
export const DOCKER_COPY_CAP = 5;
/** Ports named before the rest are counted. */
export const DOCKER_PORT_CAP = 12;
/** Warnings spoken before the rest are counted. */
export const DOCKER_WARNING_CAP = 8;

function baseName(pathOrName: string): string {
  return pathOrName.split(/[\\/]/).pop() ?? pathOrName;
}

/** True for Dockerfile, Dockerfile.<anything> and <anything>.dockerfile. */
export function isDockerfileName(pathOrName: string): boolean {
  const name = baseName(pathOrName).toLowerCase();
  return (
    name === 'dockerfile' ||
    (name.startsWith('dockerfile.') && name.length > 'dockerfile.'.length) ||
    (name.endsWith('.dockerfile') && name.length > '.dockerfile'.length)
  );
}

const SECRET_SEGMENTS = new Set([
  'secret',
  'secrets',
  'password',
  'passwd',
  'pwd',
  'token',
  'tokens',
  'credential',
  'credentials',
  'private',
  'auth',
  'session',
  'cookie',
  'apikey',
  'accesskey',
  'secretkey',
  'privatekey',
  'clientsecret',
]);

/**
 * Does this key name look like it holds a secret? Segment-based, so
 * AUTHOR and TOKENIZER are fine while API_TOKEN and
 * AWS_SECRET_ACCESS_KEY are not. A trailing KEY segment counts only
 * with a qualifier (API_KEY yes; MONKEY, a bare KEY and SORT_KEY no).
 */
export function isSecretLookingName(name: string): boolean {
  const segments = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (segments.some((segment) => SECRET_SEGMENTS.has(segment))) {
    return true;
  }
  // api_key / access_key / secret_key as two segments.
  for (let i = 0; i + 1 < segments.length; i += 1) {
    if (
      segments[i + 1] === 'key' &&
      ['api', 'access', 'secret', 'private', 'signing', 'encryption'].includes(
        segments[i],
      )
    ) {
      return true;
    }
  }
  return segments.includes('key') && segments.length > 1 && segments[0] !== 'sort';
}

/** Redact credentials in a URL: https://user:pass@host → user:redacted@. */
function redactUrlCredentials(text: string): string {
  return text.replace(
    /([a-z][a-z0-9+.-]*:\/\/[^/\s:@]+):([^/\s@]+)@/gi,
    '$1:redacted@',
  );
}

/**
 * A CMD/ENTRYPOINT token list with secret-looking values redacted:
 * --token=abc, --token abc, API_KEY=abc, Bearer abc.
 */
function redactCommandTokens(tokens: string[]): string[] {
  const out: string[] = [];
  let redactNext = false;
  for (const token of tokens) {
    if (redactNext) {
      out.push('redacted');
      redactNext = false;
      continue;
    }
    const eq = token.indexOf('=');
    if (eq > 0) {
      const key = token.slice(0, eq).replace(/^--?/, '');
      if (isSecretLookingName(key)) {
        out.push(`${token.slice(0, eq)}=redacted`);
        continue;
      }
    }
    if (/^--?[a-z]/i.test(token) && isSecretLookingName(token.replace(/^--?/, ''))) {
      out.push(token);
      redactNext = true;
      continue;
    }
    if (/^bearer$/i.test(token)) {
      out.push(token);
      redactNext = true;
      continue;
    }
    out.push(redactUrlCredentials(token));
  }
  return out;
}

function redactShellCommand(text: string): string {
  let out = redactUrlCredentials(text);
  out = out.replace(
    /\b([A-Za-z_][A-Za-z0-9_]*)=([^\s'"]+|'[^']*'|"[^"]*")/g,
    (whole, key: string) =>
      isSecretLookingName(key) ? `${key}=redacted` : whole,
  );
  out = out.replace(
    /(--?[a-z][a-z0-9_-]*)([=\s]+)([^\s'"]+|'[^']*'|"[^"]*")/gi,
    (whole, flag: string, sep: string) =>
      isSecretLookingName(flag.replace(/^--?/, ''))
        ? `${flag}${sep}redacted`
        : whole,
  );
  out = out.replace(/\bBearer\s+\S+/gi, 'Bearer redacted');
  return out;
}

function capSpoken(text: string, max = 160): string {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

/** Shell-ish tokenizer: quotes and backslash escapes honoured. */
export function tokenizeDockerArgs(text: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: string | undefined;
  let started = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) {
        quote = undefined;
      } else if (ch === '\\' && quote === '"' && i + 1 < text.length) {
        current += text[i + 1];
        i += 1;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (ch === '\\' && i + 1 < text.length) {
      current += text[i + 1];
      started = true;
      i += 1;
    } else if (/\s/.test(ch)) {
      if (started || current) {
        tokens.push(current);
        current = '';
        started = false;
      }
    } else {
      current += ch;
      started = true;
    }
  }
  if (started || current) {
    tokens.push(current);
  }
  return tokens;
}

/** Parse a JSON-array instruction body; undefined when not one. */
function parseJsonArray(text: string): string[] | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith('[')) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (
      Array.isArray(parsed) &&
      parsed.every((item) => typeof item === 'string')
    ) {
      return parsed as string[];
    }
  } catch {
    return undefined;
  }
  return undefined;
}

interface LogicalLine {
  text: string;
  line: number;
}

/**
 * Physical lines → logical instruction lines: parser directives
 * (# escape=`), full-line comments and blanks dropped, line
 * continuations joined, heredoc bodies (RUN <<EOF … EOF) consumed
 * so their contents are never mistaken for instructions.
 */
function logicalLines(text: string): LogicalLine[] {
  const physical = text.split(/\r\n|\r|\n/);
  let escape = '\\';
  let seenInstruction = false;
  const out: LogicalLine[] = [];
  let pending: LogicalLine | undefined;
  let heredocs: string[] = [];

  const flush = () => {
    if (pending && pending.text.trim()) {
      out.push(pending);
      const found = [
        ...pending.text.matchAll(/<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/g),
      ].map((match) => match[1]);
      if (/^\s*(RUN|COPY|ADD)\b/i.test(pending.text)) {
        heredocs = found;
      }
    }
    pending = undefined;
  };

  for (let i = 0; i < physical.length; i += 1) {
    const raw = physical[i];
    if (heredocs.length > 0) {
      if (raw.trim() === heredocs[0]) {
        heredocs = heredocs.slice(1);
      }
      continue;
    }
    const trimmed = raw.trim();
    if (!pending && !seenInstruction && trimmed.startsWith('#')) {
      const directive = /^#\s*escape\s*=\s*(\S)/i.exec(trimmed);
      if (directive) {
        escape = directive[1];
      }
      continue;
    }
    if (!trimmed || trimmed.startsWith('#')) {
      // Comments are stripped before instructions are assembled,
      // including between continuation lines.
      continue;
    }
    seenInstruction = true;
    const line = raw.replace(/\s+$/, '');
    const continues =
      line.endsWith(escape) &&
      (escape !== '\\' || !line.endsWith('\\\\'));
    const piece = continues ? line.slice(0, -escape.length) : line;
    if (pending) {
      pending.text += ` ${piece.trim()}`;
    } else {
      pending = { text: piece, line: i + 1 };
    }
    if (!continues) {
      flush();
    }
  }
  flush();
  return out;
}

/**
 * Resolve $VAR / ${VAR} / ${VAR:-default} in a base image from
 * non-secret global ARG defaults. A secret-looking variable is
 * left as its name — its default is never spoken.
 */
function resolveImageVars(image: string, globalArgs: DockerArg[]): string {
  const defaults = new Map(
    globalArgs
      .filter((arg) => arg.defaultValue !== undefined)
      .map((arg) => [arg.name, arg.defaultValue as string]),
  );
  return image.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (whole, braced?: string, fallback?: string, bare?: string) => {
      const name = braced ?? bare ?? '';
      if (isSecretLookingName(name)) {
        return `\${${name}}`;
      }
      return defaults.get(name) ?? fallback ?? whole;
    },
  );
}

/** Split an image reference into spoken form, tag and digest flag. */
function describeImage(image: string): {
  spoken: string;
  tag?: string;
  digest: boolean;
} {
  const at = image.indexOf('@');
  const digest = at >= 0;
  const withoutDigest = digest ? image.slice(0, at) : image;
  const lastSlash = withoutDigest.lastIndexOf('/');
  const colon = withoutDigest.lastIndexOf(':');
  const tag =
    colon > lastSlash ? withoutDigest.slice(colon + 1) : undefined;
  return {
    spoken: digest
      ? `${withoutDigest} pinned by digest`
      : withoutDigest,
    tag: tag || undefined,
    digest,
  };
}

const KNOWN_INSTRUCTIONS = new Set([
  'FROM',
  'RUN',
  'CMD',
  'LABEL',
  'MAINTAINER',
  'EXPOSE',
  'ENV',
  'ADD',
  'COPY',
  'ENTRYPOINT',
  'VOLUME',
  'USER',
  'WORKDIR',
  'ARG',
  'ONBUILD',
  'STOPSIGNAL',
  'HEALTHCHECK',
  'SHELL',
]);

const DEPENDENCY_INSTALL =
  /\b(?:npm\s+(?:ci|install|i)\b|yarn\s+(?:install|--frozen-lockfile)\b|yarn\s*(?:&&|;|$)|pnpm\s+(?:install|i)\b|pip3?\s+install\b|pipenv\s+install\b|poetry\s+install\b|bundle\s+install\b|composer\s+install\b|go\s+mod\s+download\b|cargo\s+(?:fetch|build)\b|mvn\b[^&|;]*\bdependency:|gradle\w*\s+dependencies\b)/;

function analyzeRun(body: string): Omit<DockerRun, 'line'> {
  const json = parseJsonArray(body);
  const text = json ? json.join(' ') : body;
  const aptGet = /\bapt(?:-get)?\s+(?:-[\w-]+\s+)*(?:update|install)\b/.test(
    text,
  );
  return {
    aptGet,
    aptInstall: /\bapt(?:-get)?\s+(?:-[\w-]+\s+)*install\b/.test(text),
    aptCleanup: /rm\s+[^&|;]*\/var\/lib\/apt\/lists/.test(text),
    noInstallRecommends: text.includes('--no-install-recommends'),
    dependencyInstall: DEPENDENCY_INSTALL.test(text),
  };
}

/** ENV body → key names only. Both KEY=value and legacy KEY value. */
function envKeyNames(body: string): string[] {
  const first = /^([A-Za-z_][A-Za-z0-9_]*)\s*(=|\s|$)/.exec(body.trim());
  if (!first) {
    return [];
  }
  if (first[2] !== '=') {
    // Legacy form: ENV KEY the rest of the line is the value.
    return [first[1]];
  }
  const keys: string[] = [];
  for (const token of tokenizeDockerArgs(body)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(token);
    if (match) {
      keys.push(match[1]);
    }
  }
  return keys;
}

function parseArg(body: string, line: number, global: boolean): DockerArg | undefined {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/.exec(body.trim());
  if (!match) {
    return undefined;
  }
  const name = match[1];
  const secretLooking = isSecretLookingName(name);
  const arg: DockerArg = {
    name,
    line,
    hasDefault: match[2] !== undefined,
    secretLooking,
  };
  if (global && !secretLooking && match[2] !== undefined) {
    arg.defaultValue = match[2].trim().replace(/^["']|["']$/g, '');
  }
  return arg;
}

function parseCommand(body: string, line: number): DockerCommand {
  const json = parseJsonArray(body);
  if (json) {
    return {
      form: 'exec',
      text: capSpoken(redactCommandTokens(json).join(' ')),
      line,
    };
  }
  return { form: 'shell', text: capSpoken(redactShellCommand(body)), line };
}

function parseCopy(
  body: string,
  line: number,
  add: boolean,
): DockerCopy | undefined {
  let rest = body.trim();
  let fromStage: string | undefined;
  // Flags: --from=builder --chown=user:group --chmod=755 --link …
  for (;;) {
    const flag = /^--([a-z-]+)(?:=(\S+))?\s+/.exec(rest);
    if (!flag) {
      break;
    }
    if (flag[1] === 'from') {
      fromStage = flag[2];
    }
    rest = rest.slice(flag[0].length);
  }
  const json = parseJsonArray(rest);
  const parts = json ?? tokenizeDockerArgs(rest);
  if (parts.length < 2) {
    return undefined;
  }
  return {
    sources: parts
      .slice(0, -1)
      .map((source) => capSpoken(redactUrlCredentials(source), 80)),
    destination: capSpoken(parts[parts.length - 1], 80),
    fromStage,
    add,
    line,
  };
}

function parsePorts(body: string): string[] {
  return tokenizeDockerArgs(body).filter((token) =>
    /^(\d+(?:-\d+)?|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?)(?:\/(?:tcp|udp|sctp))?$/i.test(
      token,
    ),
  );
}

/** Parse a Dockerfile into stages. Values never survive parsing. */
export function parseDockerfile(text: string): ParsedDockerfile {
  const stages: DockerStage[] = [];
  const globalArgs: DockerArg[] = [];
  const unknownInstructions: ParsedDockerfile['unknownInstructions'] = [];
  let instructionCount = 0;
  let current: DockerStage | undefined;

  for (const { text: logical, line } of logicalLines(text)) {
    const match = /^\s*([A-Za-z]+)\s*(.*)$/.exec(logical);
    if (!match) {
      continue;
    }
    const instruction = match[1].toUpperCase();
    const body = match[2].trim();
    if (!KNOWN_INSTRUCTIONS.has(instruction)) {
      unknownInstructions.push({ word: match[1], line });
      continue;
    }
    instructionCount += 1;

    if (instruction === 'FROM') {
      const tokens = tokenizeDockerArgs(body);
      let platform: string | undefined;
      let index = 0;
      while (tokens[index]?.startsWith('--')) {
        const flag = tokens[index];
        if (flag.startsWith('--platform=')) {
          platform = flag.slice('--platform='.length);
        }
        index += 1;
      }
      const rawImage = tokens[index] ?? '';
      let name: string | undefined;
      if (
        tokens[index + 1]?.toLowerCase() === 'as' &&
        tokens[index + 2]
      ) {
        name = tokens[index + 2].toLowerCase();
      }
      const resolved = resolveImageVars(rawImage, globalArgs);
      const described = describeImage(resolved);
      const baseStage = stages.find(
        (stage) => stage.name === resolved.toLowerCase(),
      );
      current = {
        name,
        baseImage: described.spoken,
        baseTag: described.tag,
        baseDigest: described.digest,
        baseStage: baseStage?.name,
        platform,
        line,
        exposedPorts: [],
        envKeys: [],
        envEntries: [],
        args: [],
        copies: [],
        runs: [],
        volumes: [],
        healthcheck: false,
      };
      if (baseStage) {
        // Image config is inherited from the base stage until
        // overridden: workdir, user, env, ports, entrypoint, cmd.
        current.workdir = baseStage.workdir;
        current.user = baseStage.user;
        current.userLine = baseStage.userLine;
        current.exposedPorts = [...baseStage.exposedPorts];
        current.envKeys = [...baseStage.envKeys];
        current.envEntries = [...baseStage.envEntries];
        current.entrypoint = baseStage.entrypoint;
        current.cmd = baseStage.cmd;
        current.volumes = [...baseStage.volumes];
        current.healthcheck = baseStage.healthcheck;
      }
      stages.push(current);
      continue;
    }

    if (instruction === 'ARG' && !current) {
      const arg = parseArg(body, line, true);
      if (arg) {
        globalArgs.push(arg);
      }
      continue;
    }
    if (!current) {
      continue;
    }

    switch (instruction) {
      case 'WORKDIR':
        current.workdir = capSpoken(body, 80);
        break;
      case 'USER':
        current.user = tokenizeDockerArgs(body)[0] ?? body;
        current.userLine = line;
        break;
      case 'EXPOSE':
        for (const port of parsePorts(body)) {
          if (!current.exposedPorts.includes(port)) {
            current.exposedPorts.push(port);
          }
        }
        break;
      case 'ENV':
        for (const key of envKeyNames(body)) {
          if (!current.envKeys.includes(key)) {
            current.envKeys.push(key);
          }
          current.envEntries.push({ key, line });
        }
        break;
      case 'ARG': {
        const arg = parseArg(body, line, false);
        if (arg) {
          current.args.push(arg);
        }
        break;
      }
      case 'COPY':
      case 'ADD': {
        const copy = parseCopy(body, line, instruction === 'ADD');
        if (copy) {
          current.copies.push(copy);
        }
        break;
      }
      case 'RUN':
        current.runs.push({ line, ...analyzeRun(body) });
        break;
      case 'ENTRYPOINT':
        current.entrypoint = parseCommand(body, line);
        break;
      case 'CMD':
        current.cmd = parseCommand(body, line);
        break;
      case 'VOLUME': {
        const json = parseJsonArray(body);
        const volumes = json ?? tokenizeDockerArgs(body);
        for (const volume of volumes) {
          if (!current.volumes.includes(volume)) {
            current.volumes.push(capSpoken(volume, 80));
          }
        }
        break;
      }
      case 'HEALTHCHECK':
        if (!/^NONE\b/i.test(body)) {
          current.healthcheck = true;
        }
        break;
      default:
        break;
    }
  }

  return { stages, globalArgs, instructionCount, unknownInstructions };
}

function stageLabel(stage: DockerStage, index: number): string {
  return stage.name ?? `stage ${index + 1}`;
}

function isRootUser(user: string): boolean {
  const name = user.split(':')[0].trim().toLowerCase();
  return name === 'root' || name === '0';
}

/** The capped warning check behind "check this dockerfile". */
export function checkDockerfile(parsed: ParsedDockerfile): DockerWarning[] {
  const warnings: DockerWarning[] = [];
  const { stages, globalArgs } = parsed;

  const secretNames = new Map<string, DockerWarning>();
  const noteSecret = (
    name: string,
    nameKind: 'ARG' | 'ENV',
    line: number,
    stage?: string,
  ) => {
    const key = `${nameKind}:${name.toUpperCase()}`;
    if (!secretNames.has(key)) {
      secretNames.set(key, {
        kind: 'secretName',
        line,
        name,
        nameKind,
        stage,
      });
    }
  };
  for (const arg of globalArgs) {
    if (arg.secretLooking) {
      noteSecret(arg.name, 'ARG', arg.line);
    }
  }

  stages.forEach((stage, index) => {
    const label = stageLabel(stage, index);
    // Unpinned base image (scratch and stage references excluded;
    // a variable we could not resolve is not judged).
    if (
      !stage.baseStage &&
      stage.baseImage.toLowerCase() !== 'scratch' &&
      !stage.baseImage.includes('$') &&
      !stage.baseDigest
    ) {
      if (!stage.baseTag) {
        warnings.push({
          kind: 'noTag',
          line: stage.line,
          stage: label,
          image: stage.baseImage,
        });
      } else if (stage.baseTag.toLowerCase() === 'latest') {
        warnings.push({
          kind: 'latestTag',
          line: stage.line,
          stage: label,
          image: stage.baseImage,
        });
      }
    }
    for (const arg of stage.args) {
      if (arg.secretLooking) {
        noteSecret(arg.name, 'ARG', arg.line, label);
      }
    }
    for (const entry of stage.envEntries) {
      if (isSecretLookingName(entry.key)) {
        noteSecret(entry.key, 'ENV', entry.line, label);
      }
    }
    for (const run of stage.runs) {
      if (!run.aptGet) {
        continue;
      }
      const missingCleanup = !run.aptCleanup;
      const missingRecommends = run.aptInstall && !run.noInstallRecommends;
      if (missingCleanup || missingRecommends) {
        warnings.push({
          kind: 'aptHygiene',
          line: run.line,
          stage: label,
          missingCleanup,
          missingRecommends,
        });
      }
    }
    const install = stage.runs.find((run) => run.dependencyInstall);
    if (install) {
      for (const copy of stage.copies) {
        const broad = copy.sources.some((source) =>
          ['.', './', '*'].includes(source),
        );
        if (broad && !copy.fromStage && copy.line < install.line) {
          warnings.push({
            kind: 'broadCopy',
            line: copy.line,
            stage: label,
            installLine: install.line,
          });
          break;
        }
      }
    }
  });
  warnings.push(...secretNames.values());

  const final = stages[stages.length - 1];
  if (final) {
    const label = stageLabel(final, stages.length - 1);
    if (!final.user) {
      warnings.push({
        kind: 'rootUser',
        line: final.line,
        stage: label,
        explicitRoot: false,
      });
    } else if (isRootUser(final.user)) {
      warnings.push({
        kind: 'rootUser',
        line: final.userLine ?? final.line,
        stage: label,
        explicitRoot: true,
      });
    }
    if (final.cmd?.form === 'shell') {
      warnings.push({
        kind: 'shellCommand',
        line: final.cmd.line,
        stage: label,
        commandKind: 'CMD',
      });
    }
    if (final.entrypoint?.form === 'shell') {
      warnings.push({
        kind: 'shellCommand',
        line: final.entrypoint.line,
        stage: label,
        commandKind: 'ENTRYPOINT',
      });
    }
  }

  return warnings.sort((a, b) => a.line - b.line);
}

function joinCapped(
  items: string[],
  cap: number,
  language: DockerLanguage,
  moreWord: string,
): string {
  const named = items.slice(0, cap);
  const rest = items.length - named.length;
  const joined =
    named.length <= 1
      ? (named[0] ?? '')
      : `${named.slice(0, -1).join(', ')} ${language === 'hi' ? 'और' : 'and'} ${named[named.length - 1]}`;
  if (rest <= 0) {
    return joined;
  }
  return language === 'hi'
    ? `${joined}, और ${rest} ${moreWord}`
    : `${joined}, and ${rest} more ${moreWord}`;
}

function copySummary(copy: DockerCopy, language: DockerLanguage): string {
  const broad = copy.sources.some((source) =>
    ['.', './', '*'].includes(source),
  );
  const sources = broad
    ? language === 'hi'
      ? 'पूरी build context'
      : 'the whole build context'
    : joinCapped(copy.sources, 3, language, 'sources');
  const verb = copy.add ? 'adds' : 'copies';
  const from = copy.fromStage
    ? language === 'hi'
      ? ` stage ${copy.fromStage} से`
      : ` from stage ${copy.fromStage}`
    : '';
  return language === 'hi'
    ? `${sources}${from} को ${copy.destination} में ${copy.add ? 'add' : 'copy'} करता है`
    : `${verb} ${sources}${from} to ${copy.destination}`;
}

function stageSummary(
  stage: DockerStage,
  index: number,
  total: number,
  language: DockerLanguage,
): string {
  const label = stageLabel(stage, index);
  const parts: string[] = [];
  if (language === 'hi') {
    parts.push(
      total === 1
        ? `Base image ${stage.baseImage} है`
        : `Stage ${index + 1}${stage.name ? `, नाम ${stage.name},` : ''} base image ${stage.baseImage} से शुरू होता है`,
    );
    if (stage.platform) {
      parts.push(`platform ${stage.platform}`);
    }
    if (stage.workdir) {
      parts.push(`working directory ${stage.workdir} है`);
    }
    if (stage.envKeys.length > 0) {
      parts.push(
        `env keys सिर्फ़ नाम से: ${joinCapped(stage.envKeys, DOCKER_KEY_CAP, language, 'keys')}`,
      );
    }
    if (stage.args.length > 0) {
      parts.push(
        `build args: ${joinCapped(stage.args.map((arg) => arg.name), DOCKER_KEY_CAP, language, 'args')}`,
      );
    }
    for (const copy of stage.copies.slice(0, DOCKER_COPY_CAP)) {
      parts.push(copySummary(copy, language));
    }
    if (stage.copies.length > DOCKER_COPY_CAP) {
      parts.push(`और ${stage.copies.length - DOCKER_COPY_CAP} copies`);
    }
    if (stage.runs.length > 0) {
      parts.push(`${stage.runs.length} run steps हैं`);
    }
    if (stage.exposedPorts.length > 0) {
      parts.push(
        `ports expose करता है: ${joinCapped(stage.exposedPorts, DOCKER_PORT_CAP, language, 'ports')}`,
      );
    }
    if (stage.user) {
      parts.push(`user ${stage.user} के रूप में चलता है`);
    }
    if (stage.entrypoint) {
      parts.push(`entrypoint है: ${stage.entrypoint.text}`);
    }
    if (stage.cmd) {
      parts.push(`command है: ${stage.cmd.text}`);
    }
    if (stage.volumes.length > 0) {
      parts.push(
        `volumes: ${joinCapped(stage.volumes, 4, language, 'volumes')}`,
      );
    }
    if (stage.healthcheck) {
      parts.push('healthcheck है');
    }
    void label;
    return `${parts.join('; ')}।`;
  }

  parts.push(
    total === 1
      ? `It builds on ${stage.baseImage}`
      : `Stage ${index + 1}${stage.name ? `, named ${stage.name},` : ''} builds on ${stage.baseImage}`,
  );
  if (stage.platform) {
    parts.push(`for platform ${stage.platform}`);
  }
  if (stage.workdir) {
    parts.push(`working directory ${stage.workdir}`);
  }
  if (stage.envKeys.length > 0) {
    parts.push(
      `env keys, names only: ${joinCapped(stage.envKeys, DOCKER_KEY_CAP, language, 'keys')}`,
    );
  }
  if (stage.args.length > 0) {
    parts.push(
      `build args: ${joinCapped(stage.args.map((arg) => arg.name), DOCKER_KEY_CAP, language, 'args')}`,
    );
  }
  for (const copy of stage.copies.slice(0, DOCKER_COPY_CAP)) {
    parts.push(copySummary(copy, language));
  }
  if (stage.copies.length > DOCKER_COPY_CAP) {
    parts.push(`and ${stage.copies.length - DOCKER_COPY_CAP} more copies`);
  }
  if (stage.runs.length > 0) {
    parts.push(
      `${stage.runs.length} run ${stage.runs.length === 1 ? 'step' : 'steps'}`,
    );
  }
  if (stage.exposedPorts.length > 0) {
    parts.push(
      `exposes ${stage.exposedPorts.length === 1 ? 'port' : 'ports'} ${joinCapped(stage.exposedPorts, DOCKER_PORT_CAP, language, 'ports')}`,
    );
  }
  if (stage.user) {
    parts.push(`runs as user ${stage.user}`);
  }
  if (stage.entrypoint) {
    parts.push(`entrypoint: ${stage.entrypoint.text}`);
  }
  if (stage.cmd) {
    parts.push(`command: ${stage.cmd.text}`);
  }
  if (stage.volumes.length > 0) {
    parts.push(
      `volumes: ${joinCapped(stage.volumes, 4, language, 'volumes')}`,
    );
  }
  if (stage.healthcheck) {
    parts.push('with a healthcheck');
  }
  return `${parts.join('; ')}.`;
}

function noStages(
  fileName: string,
  language: DockerLanguage,
): string {
  return language === 'hi'
    ? `${fileName} में कोई FROM instruction नहीं मिली, इसलिए यह Dockerfile की तरह नहीं पढ़ा जा सकता।`
    : `${fileName} has no FROM instruction, so there is no image build to explain.`;
}

/** "Explain this dockerfile" — the whole build shape, spoken. */
export function formatDockerExplain(
  text: string,
  fileName: string,
  language: DockerLanguage = 'en',
): string {
  const parsed = parseDockerfile(text);
  if (parsed.stages.length === 0) {
    return noStages(fileName, language);
  }
  const parts: string[] = [];
  const stageCount = parsed.stages.length;
  parts.push(
    language === 'hi'
      ? `${fileName} एक ${stageCount === 1 ? 'single-stage' : `${stageCount}-stage`} Docker build है।`
      : `${fileName} is a ${stageCount === 1 ? 'single-stage' : `${stageCount}-stage`} Docker build.`,
  );
  if (parsed.globalArgs.length > 0) {
    const names = parsed.globalArgs.map((arg) => arg.name);
    parts.push(
      language === 'hi'
        ? `पहले FROM से पहले build args: ${joinCapped(names, DOCKER_KEY_CAP, language, 'args')}।`
        : `Build args before the first FROM: ${joinCapped(names, DOCKER_KEY_CAP, language, 'args')}.`,
    );
  }
  parsed.stages
    .slice(0, DOCKER_STAGE_CAP)
    .forEach((stage, index) => {
      parts.push(stageSummary(stage, index, stageCount, language));
    });
  if (stageCount > DOCKER_STAGE_CAP) {
    const final = parsed.stages[stageCount - 1];
    parts.push(
      language === 'hi'
        ? `और ${stageCount - DOCKER_STAGE_CAP} stages हैं; आख़िरी stage ${final.baseImage} पर बनता है।`
        : `And ${stageCount - DOCKER_STAGE_CAP} more stages; the final stage builds on ${final.baseImage}.`,
    );
  }
  const final = parsed.stages[stageCount - 1];
  if (!final.cmd && !final.entrypoint) {
    parts.push(
      language === 'hi'
        ? 'इस फाइल में कोई CMD या ENTRYPOINT नहीं है, इसलिए base image का default command चलेगा।'
        : 'No CMD or ENTRYPOINT in this file, so the base image default command runs.',
    );
  }
  if (!final.user) {
    parts.push(
      language === 'hi'
        ? 'कोई USER instruction नहीं है, इसलिए container root के रूप में चल सकता है, जब तक base image कोई user set न करे।'
        : 'No USER instruction, so the container may run as root unless the base image sets a user.',
    );
  }
  return parts.join(' ');
}

/** "What base image does this use" — per stage, final named. */
export function formatDockerBaseImage(
  text: string,
  fileName: string,
  language: DockerLanguage = 'en',
): string {
  const parsed = parseDockerfile(text);
  if (parsed.stages.length === 0) {
    return noStages(fileName, language);
  }
  if (parsed.stages.length === 1) {
    const stage = parsed.stages[0];
    return language === 'hi'
      ? `${fileName} का base image ${stage.baseImage} है।`
      : `${fileName} uses base image ${stage.baseImage}.`;
  }
  const named = parsed.stages
    .slice(0, DOCKER_STAGE_CAP)
    .map(
      (stage, index) =>
        `${stageLabel(stage, index)}: ${stage.baseImage}`,
    );
  const rest = parsed.stages.length - named.length;
  const final = parsed.stages[parsed.stages.length - 1];
  if (language === 'hi') {
    return `${fileName} में ${parsed.stages.length} stages हैं — ${named.join('; ')}${rest > 0 ? `; और ${rest} stages` : ''}। आख़िरी image ${final.baseImage} पर बनती है।`;
  }
  return `${fileName} has ${parsed.stages.length} stages — ${named.join('; ')}${rest > 0 ? `; and ${rest} more stages` : ''}. The final image builds on ${final.baseImage}.`;
}

/** "What ports does this expose" — final stage, others noted. */
export function formatDockerPorts(
  text: string,
  fileName: string,
  language: DockerLanguage = 'en',
): string {
  const parsed = parseDockerfile(text);
  if (parsed.stages.length === 0) {
    return noStages(fileName, language);
  }
  const final = parsed.stages[parsed.stages.length - 1];
  const earlier = [
    ...new Set(
      parsed.stages
        .slice(0, -1)
        .flatMap((stage) => stage.exposedPorts)
        .filter((port) => !final.exposedPorts.includes(port)),
    ),
  ];
  if (final.exposedPorts.length === 0) {
    const base =
      language === 'hi'
        ? `${fileName} की आख़िरी stage कोई port expose नहीं करती। Base image फिर भी कोई port expose कर सकती है; EXPOSE सिर्फ़ documentation है।`
        : `The final stage of ${fileName} exposes no ports. The base image may still expose some; EXPOSE is only documentation.`;
    if (earlier.length === 0) {
      return base;
    }
    return (
      base +
      (language === 'hi'
        ? ` पहले की stages में ${joinCapped(earlier, DOCKER_PORT_CAP, language, 'ports')} थे।`
        : ` Earlier stages exposed ${joinCapped(earlier, DOCKER_PORT_CAP, language, 'ports')}.`)
    );
  }
  const ports = joinCapped(
    final.exposedPorts,
    DOCKER_PORT_CAP,
    language,
    'ports',
  );
  const base =
    language === 'hi'
      ? `${fileName} ${final.exposedPorts.length === 1 ? 'port' : 'ports'} expose करता है: ${ports}।`
      : `${fileName} exposes ${final.exposedPorts.length === 1 ? 'port' : 'ports'} ${ports}.`;
  if (earlier.length === 0) {
    return base;
  }
  return (
    base +
    (language === 'hi'
      ? ` पहले की stages में इसके अलावा ${joinCapped(earlier, DOCKER_PORT_CAP, language, 'ports')} भी थे, जो final image में नहीं हैं।`
      : ` Earlier stages also exposed ${joinCapped(earlier, DOCKER_PORT_CAP, language, 'ports')}, which are not in the final image.`)
  );
}

function warningText(
  warning: DockerWarning,
  language: DockerLanguage,
): string {
  const line =
    language === 'hi' ? `लाइन ${warning.line}` : `Line ${warning.line}`;
  if (language === 'hi') {
    switch (warning.kind) {
      case 'secretName':
        return `${line}: ${warning.nameKind} का नाम ${warning.name} secret जैसा लगता है। सिर्फ़ नाम बोल रहा हूँ, value नहीं; build args और env image history में दिख सकते हैं, इसलिए secret को build secret या runtime पर दें।`;
      case 'rootUser':
        return warning.explicitRoot
          ? `${line}: container root user के रूप में चलता है। एक non-root USER जोड़िए।`
          : `${line}: कोई USER instruction नहीं है, इसलिए container root के रूप में चल सकता है, जब तक base image कोई user set न करे।`;
      case 'noTag':
        return `${line}: base image ${warning.image} पर कोई tag नहीं है, इसलिए Docker latest लेगा और build बदल सकता है। एक version tag pin कीजिए।`;
      case 'latestTag':
        return `${line}: base image ${warning.image} latest tag इस्तेमाल करती है, इसलिए build बदल सकता है। एक version tag pin कीजिए।`;
      case 'aptHygiene': {
        const missing = [
          warning.missingCleanup
            ? 'apt lists की cleanup नहीं है (rm -rf /var/lib/apt/lists)'
            : '',
          warning.missingRecommends ? '--no-install-recommends नहीं है' : '',
        ]
          .filter(Boolean)
          .join(' और ');
        return `${line}: apt-get में ${missing}, इसलिए image बड़ी होगी।`;
      }
      case 'broadCopy':
        return `${line}: पूरी build context dependency install (लाइन ${warning.installLine}) से पहले copy होती है, इसलिए हर code change पर dependencies फिर से install होंगी। पहले सिर्फ़ dependency manifests copy कीजिए।`;
      case 'shellCommand':
        return `${line}: ${warning.commandKind} shell form में है, इसलिए process shell के child के रूप में चलेगा और signals ठीक से नहीं मिलेंगे। JSON array form इस्तेमाल कीजिए।`;
    }
  }
  switch (warning.kind) {
    case 'secretName':
      return `${line}: the ${warning.nameKind} name ${warning.name} looks like a secret. I am speaking the name only, never the value; build args and env can show in image history, so pass secrets as build secrets or at runtime instead.`;
    case 'rootUser':
      return warning.explicitRoot
        ? `${line}: the container runs as the root user. Add a non-root USER.`
        : `${line}: no USER instruction, so the container may run as root unless the base image sets a user.`;
    case 'noTag':
      return `${line}: base image ${warning.image} has no tag, so Docker pulls latest and the build can change under you. Pin a version tag.`;
    case 'latestTag':
      return `${line}: base image ${warning.image} uses the latest tag, so the build can change under you. Pin a version tag.`;
    case 'aptHygiene': {
      const missing = [
        warning.missingCleanup
          ? 'no cleanup of the apt lists (rm -rf /var/lib/apt/lists)'
          : '',
        warning.missingRecommends ? 'no --no-install-recommends' : '',
      ]
        .filter(Boolean)
        .join(' and ');
      return `${line}: apt-get with ${missing}, so the image will be larger than it needs to be.`;
    }
    case 'broadCopy':
      return `${line}: the whole build context is copied before the dependency install on line ${warning.installLine}, so every code change reinstalls dependencies. Copy only the dependency manifests first.`;
    case 'shellCommand':
      return `${line}: ${warning.commandKind} is in shell form, so the process runs as a shell child and may not receive signals. Use the JSON array form.`;
  }
}

/** "Check this dockerfile" — capped spoken warnings. */
export function formatDockerCheck(
  text: string,
  fileName: string,
  language: DockerLanguage = 'en',
): string {
  const parsed = parseDockerfile(text);
  if (parsed.stages.length === 0) {
    return noStages(fileName, language);
  }
  const warnings = checkDockerfile(parsed);
  if (warnings.length === 0) {
    return language === 'hi'
      ? `${fileName} की check में कोई warning नहीं मिली। मैंने base image tags, root user, apt-get cleanup, copy order, secret जैसे नाम और shell-form command check किए। यह static check है; image build या run नहीं किया।`
      : `No warnings in ${fileName}. I checked base image tags, root user, apt-get cleanup, copy order, secret-looking names and shell-form commands. This is a static check; nothing was built or run.`;
  }
  const named = warnings
    .slice(0, DOCKER_WARNING_CAP)
    .map((warning, index) => `${index + 1}. ${warningText(warning, language)}`);
  const rest = warnings.length - named.length;
  const header =
    language === 'hi'
      ? `${fileName} की check: ${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'} मिलीं।`
      : `Dockerfile check of ${fileName}: ${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'} found.`;
  const tail =
    rest > 0
      ? language === 'hi'
        ? ` और ${rest} warnings हैं।`
        : ` And ${rest} more warnings.`
      : '';
  return `${header} ${named.join(' ')}${tail}`;
}

export function formatDockerNoEditor(
  language: DockerLanguage = 'en',
): string {
  return language === 'hi'
    ? 'कोई फाइल खुली नहीं है। पहले एक Dockerfile खोलिए, फिर पूछिए।'
    : 'No file is open. Open a Dockerfile first, then ask again.';
}

/** Non-Dockerfile refusal, naming the file that is actually open. */
export function formatNotDockerfile(
  fileName: string,
  language: DockerLanguage = 'en',
): string {
  return language === 'hi'
    ? `${fileName} Dockerfile नहीं है, इसलिए मैं उसे Docker build की तरह नहीं पढूँगा। एक Dockerfile, Dockerfile.dev या app.dockerfile जैसी फाइल खोलिए।`
    : `${fileName} is not a Dockerfile, so I won't read it as a Docker build. Open a Dockerfile, Dockerfile.dev or app.dockerfile style file and ask again.`;
}
