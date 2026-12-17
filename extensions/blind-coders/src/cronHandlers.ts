/**
 * Cron explainer — VS Code wiring for cronPure.ts.
 *
 * "Explain this cron" reads the selection when it holds a cron,
 * else the cron at or nearest the cursor on the current line
 * (a GitHub Actions "- cron:" line, a quoted expression, or a
 * crontab line with its command), else an explicit cron: line
 * directly above or below. "When does this cron run next" speaks
 * the next three run times in local time from now; a GitHub
 * Actions schedule is UTC, so it is computed in UTC and converted.
 * A dictated expression ("explain cron 0 9 * * 1-5") needs no
 * editor. Asked in Hindi, answers are spoken in Hindi. Nothing
 * here edits anything.
 */

import * as vscode from 'vscode';
import type { SpeakFn } from './commands';
import {
  explainCron as explainSchedule,
  findCronInLine,
  findCronInSelection,
  formatCronInvalid,
  formatCronNextRuns,
  formatCronNoEditor,
  formatCronNotFound,
  parseCron,
} from './cronPure';
import type { CronLanguage, CronSchedule, FoundCron } from './cronPure';

/** The cron the user means: selection, cursor line, neighbour line. */
function cronAtCursor(): FoundCron | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const selection = editor.selection;
  if (!selection.isEmpty) {
    const found = findCronInSelection(
      editor.document.getText(selection),
    );
    if (found) {
      return found;
    }
  }
  const line = selection.active.line;
  const onLine = findCronInLine(
    editor.document.lineAt(line).text,
    selection.active.character,
  );
  if (onLine) {
    return onLine;
  }
  // "Near the cursor": an explicit cron: line directly above or
  // below (the cursor often sits on "schedule:" itself).
  for (const neighbour of [line + 1, line - 1]) {
    if (neighbour < 0 || neighbour >= editor.document.lineCount) {
      continue;
    }
    const text = editor.document.lineAt(neighbour).text;
    if (/\bcron\s*:/.test(text)) {
      const found = findCronInLine(text);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

async function withCron(
  speak: SpeakFn,
  language: CronLanguage,
  expression: string | undefined,
  use: (schedule: CronSchedule, found: FoundCron) => string,
): Promise<void> {
  const found: FoundCron | undefined = expression
    ? { expression, source: 'plain' }
    : cronAtCursor();
  if (!found) {
    await speak(
      vscode.window.activeTextEditor
        ? formatCronNotFound(language)
        : formatCronNoEditor(language),
    );
    return;
  }
  const parsed = parseCron(found.expression);
  if (!parsed.ok) {
    await speak(formatCronInvalid(found.expression, parsed, language));
    return;
  }
  await speak(use(parsed.schedule, found));
}

export async function explainCron(
  speak: SpeakFn,
  language: CronLanguage = 'en',
  expression?: string,
): Promise<void> {
  await withCron(speak, language, expression, (schedule, found) =>
    explainSchedule(schedule, language, found),
  );
}

export async function cronNextRuns(
  speak: SpeakFn,
  language: CronLanguage = 'en',
  expression?: string,
): Promise<void> {
  await withCron(speak, language, expression, (schedule, found) =>
    formatCronNextRuns(schedule, new Date(), language, found),
  );
}
