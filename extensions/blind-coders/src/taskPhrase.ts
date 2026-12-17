/**
 * Task/script voice phrases — pure TypeScript, no VS Code
 * dependency. Kept out of parser.ts's parseVoiceCommand body:
 * that function is at TypeScript's control-flow-analysis size
 * limit (TS2563), and growing it inline cascades implicit-any
 * errors across the whole extension. The parser calls these two
 * helpers at the same points the phrases used to sit inline, so
 * precedence against neighbouring commands is unchanged. Exact
 * Hindi/Hinglish phrases live in parser.ts's tables; the named
 * forms ("lint task chalao", "run the dev script") live here.
 */

import type { Intent } from './parser';

/** Placeholder/negation names a transcript must never act on —
 *  the same set parser.ts guards its other named commands with. */
const PLACEHOLDER_NAMES = new Set([
  'karo', 'करो', 'message', 'branch', 'ब्रांच',
  'file', 'the file', 'the', 'फ़ाइल', 'फाइल',
]);

function isPlaceholderName(name: string): boolean {
  if (
    name
      .split(' ')
      .some(
        (token) =>
          token === 'mat' ||
          token === 'मत' ||
          token === 'nahi' ||
          token === 'nahin' ||
          token === 'नहीं',
      )
  ) {
    return true;
  }
  return PLACEHOLDER_NAMES.has(name);
}

export function parseHindiTaskPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // Parameterized Hindi tasks/scripts: run or stop one by name
  // ("lint टास्क चलाओ", "task chalao lint", "dev script chalao",
  // "lint task band karo"). Exact confirm/cancel phrases ("हाँ
  // टास्क चलाओ", "task mat chalao") are table hits above; a
  // negation captured as a name is refused, never run.
  const hindiRunTaskMatch =
    text.match(/^(?:टास्क|task)\s+(?:चलाओ|chalao)\s+(.+)$/) ||
    text.match(/^(.+?)\s+(?:टास्क|task)\s+(?:चलाओ|chalao)$/);
  const hindiRunScriptMatch =
    text.match(/^(?:स्क्रिप्ट|script)\s+(?:चलाओ|chalao)\s+(.+)$/) ||
    text.match(/^(.+?)\s+(?:स्क्रिप्ट|script)\s+(?:चलाओ|chalao)$/);
  const hindiTaskRun = hindiRunTaskMatch
    ? { match: hindiRunTaskMatch, kind: 'task' as const }
    : hindiRunScriptMatch
      ? { match: hindiRunScriptMatch, kind: 'script' as const }
      : undefined;
  if (hindiTaskRun) {
    const name = hindiTaskRun.match[1]
      .replace(/^["']|["']$/g, '')
      .trim();
    if (
      name &&
      !isPlaceholderName(name) &&
      !/^(?:haan|हाँ|mat|मत)$/.test(name) &&
      !/(?:^|\s)(?:mat|मत)(?:\s|$)/.test(name)
    ) {
      return { type: 'runNamedTask', name, kind: hindiTaskRun.kind };
    }
    return { type: 'unknown', raw };
  }
  const hindiStopTaskMatch =
    text.match(
      /^(?:टास्क|task)\s+(?:बंद\s+करो|band\s+karo|रोको|rok\s+do)\s+(.+)$/,
    ) ||
    text.match(
      /^(.+?)\s+(?:टास्क|task)\s+(?:बंद\s+करो|band\s+karo|रोको|rok\s+do)$/,
    );
  if (hindiStopTaskMatch) {
    const name = hindiStopTaskMatch[1]
      .replace(/^["']|["']$/g, '')
      .trim();
    if (name && !isPlaceholderName(name)) {
      return { type: 'stopTask', name };
    }
    return { type: 'unknown', raw };
  }
  return undefined;
}

export function parseTaskPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  // --- Tasks and scripts by voice ---------------------------------------
  // List every task/script, run one by name, stop a running one.
  // A known name runs; an unknown one is only ever a read-back
  // proposal of the closest known entry (confirmRunTask), never an
  // invented shell command. "Run task" with no name lists them, so
  // the names can be heard before one is chosen.
  if (
    text === 'list tasks' ||
    text === 'show tasks' ||
    text === 'read tasks' ||
    text === 'what tasks do i have' ||
    text === 'what are my tasks' ||
    text === 'my tasks' ||
    text === 'list tasks and scripts' ||
    text === 'list scripts and tasks' ||
    text === 'tasks and scripts' ||
    text === 'what can i run' ||
    text === 'run task' ||
    text === 'run a task' ||
    text === 'run script' ||
    text === 'run a script'
  ) {
    return { type: 'listTasks' };
  }
  if (
    text === 'confirm task' ||
    text === 'confirm run task' ||
    text === 'confirm the task'
  ) {
    return { type: 'confirmRunTask' };
  }
  if (
    text === 'cancel task run' ||
    text === 'cancel run task' ||
    text === 'cancel running the task'
  ) {
    return { type: 'cancelRunTask' };
  }
  if (
    text === 'stop task' ||
    text === 'stop the task' ||
    text === 'stop running task' ||
    text === 'stop the running task' ||
    text === 'kill task' ||
    text === 'kill the task' ||
    text === 'terminate task' ||
    text === 'cancel task' ||
    text === 'cancel the task'
  ) {
    return { type: 'stopTask' };
  }
  const stopTaskMatch =
    text.match(/^(?:stop|kill|terminate|cancel)\s+(?:the\s+)?task\s+(.+)$/) ||
    text.match(/^(?:stop|kill|terminate)\s+(?:the\s+)?(.+?)\s+task$/);
  if (stopTaskMatch) {
    const name = stopTaskMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name && name !== 'running' && !isPlaceholderName(name)) {
      return { type: 'stopTask', name };
    }
    return { type: 'unknown', raw };
  }
  const runTaskMatch =
    text.match(
      /^(?:run|start|execute)\s+(?:the\s+)?task\s+(?:named\s+|called\s+)?(.+)$/,
    ) ||
    text.match(/^(?:run|start|execute)\s+(?:the\s+)?(.+?)\s+task$/);
  if (runTaskMatch) {
    const name = runTaskMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name && !isPlaceholderName(name)) {
      return { type: 'runNamedTask', name, kind: 'task' };
    }
    return { type: 'unknown', raw };
  }
  const runScriptMatch =
    text.match(
      /^(?:run|start|execute)\s+(?:the\s+)?script\s+(?:named\s+|called\s+)?(.+)$/,
    ) ||
    text.match(/^(?:run|start|execute)\s+(?:the\s+)?(.+?)\s+script$/);
  if (runScriptMatch) {
    const name = runScriptMatch[1].replace(/^["']|["']$/g, '').trim();
    if (name && !isPlaceholderName(name)) {
      return { type: 'runNamedTask', name, kind: 'script' };
    }
    return { type: 'unknown', raw };
  }
  return undefined;
}
