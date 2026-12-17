/**
 * Cron explainer tests — pure parsing (fields, names, steps,
 * aliases, refusals naming the field), spoken explanation in
 * English and Hindi including honest day-of-month/day-of-week OR
 * semantics, deterministic next-run computation from an injected
 * now (weekends, month lengths, leap years, impossible dates,
 * UTC for GitHub Actions), line extraction, and phrase parsing
 * with negations and neighbour non-hijack. Plain node:test; the
 * editor wiring is covered end to end in test/simulate-e2e.cjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  explainCron,
  findCronInLine,
  findCronInSelection,
  formatCronNextRuns,
  nextCronRuns,
  parseCron,
} from '../cronPure';
import type { CronSchedule } from '../cronPure';
import { dictatedCron } from '../cronPhrase';
import { parseVoiceCommand } from '../parser';
import { formatHelp } from '../help';

function ok(expression: string): CronSchedule {
  const parsed = parseCron(expression);
  assert.ok(parsed.ok, `parses: ${expression}`);
  return parsed.schedule;
}

function bad(expression: string): string {
  const parsed = parseCron(expression);
  assert.ok(!parsed.ok, `refused: ${expression}`);
  return parsed.error;
}

test('parsing: fields, lists, ranges, steps and names', () => {
  const schedule = ok('0 9 * * 1-5');
  assert.deepEqual(schedule.minute.values, [0]);
  assert.deepEqual(schedule.hour.values, [9]);
  assert.deepEqual(schedule.dayOfWeek.values, [1, 2, 3, 4, 5]);
  assert.equal(schedule.dayOfMonth.restricted, false);
  assert.equal(schedule.dayOfWeek.restricted, true);

  assert.deepEqual(ok('*/15 * * * *').minute.values, [0, 15, 30, 45]);
  assert.deepEqual(ok('0,30 9,17 * * *').hour.values, [9, 17]);
  assert.deepEqual(ok('0 9-17/2 * * *').hour.values, [9, 11, 13, 15, 17]);
  assert.deepEqual(ok('2/5 * * * *').minute.values, [
    2, 7, 12, 17, 22, 27, 32, 37, 42, 47, 52, 57,
  ]);
  assert.deepEqual(ok('0 0 1 JAN-MAR *').month.values, [1, 2, 3]);
  assert.deepEqual(ok('0 0 * * MON-FRI').dayOfWeek.values, [1, 2, 3, 4, 5]);
  assert.deepEqual(ok('0 0 * * monday').dayOfWeek.values, [1]);
  // JUL and WED contain L/W but are names, not Quartz extensions.
  assert.deepEqual(ok('0 0 * JUL WED').month.values, [7]);
  assert.deepEqual(ok('0 0 * JUL WED').dayOfWeek.values, [3]);
  // 0 and 7 are both Sunday, deduplicated.
  assert.deepEqual(ok('0 0 * * 0,7').dayOfWeek.values, [0]);
  assert.deepEqual(ok('0 0 * * 5-7').dayOfWeek.values, [0, 5, 6]);
  // A step over "*" is not "restricted" in cron's day rule.
  assert.equal(ok('0 0 */2 * 1').dayOfMonth.restricted, false);
});

test('parsing: aliases expand, @reboot has no schedule', () => {
  assert.equal(ok('@hourly').expanded, '0 * * * *');
  assert.equal(ok('@daily').expanded, '0 0 * * *');
  assert.equal(ok('@weekly').expanded, '0 0 * * 0');
  assert.equal(ok('@monthly').expanded, '0 0 1 * *');
  assert.equal(ok('@yearly').expanded, '0 0 1 1 *');
  const reboot = ok('@reboot');
  assert.equal(reboot.reboot, true);
  assert.deepEqual(nextCronRuns(reboot, new Date(2026, 11, 17)), []);
  assert.match(explainCron(reboot), /no clock schedule/);
  assert.match(explainCron(reboot, 'hi'), /कोई घड़ी वाला schedule नहीं/);
});

test('parsing: invalid fields are refused naming field and why', () => {
  assert.match(bad('60 9 * * *'), /minute field has 60.*0 to 59/);
  assert.match(bad('0 24 * * *'), /hour field has 24.*0 to 23/);
  assert.match(bad('0 9 0 * *'), /day of month field has 0.*1 to 31/);
  assert.match(bad('0 9 32 * *'), /day of month field has 32/);
  assert.match(bad('0 9 * 13 *'), /month field has 13.*1 to 12/);
  assert.match(bad('0 9 * * 8'), /day of week field has 8.*0 to 6.*7 for Sunday/);
  assert.match(bad('0 9 * * 5-1'), /day of week.*runs backwards/);
  assert.match(bad('*/0 * * * *'), /minute.*step.*1 or more/);
  assert.match(bad('0 9 * FOO *'), /month field has "FOO".*JAN/);
  assert.match(bad('0 9 * * FUNDAY'), /day of week field has "FUNDAY"/);
  assert.match(bad('0 9 * *'), /5 fields.*has 4/);
  assert.match(bad('0 0 9 * * *'), /has 6.*seconds field/);
  assert.match(bad('0 9 ? * *'), /day of month.*Quartz/);
  assert.match(bad('0 9 L * *'), /Quartz/);
  assert.match(bad('0,,30 9 * * *'), /empty item/);
  assert.match(bad('@sometimes'), /not a cron alias/);
  assert.match(bad(''), /empty/);
  const hindi = parseCron('60 9 * * *');
  assert.ok(!hindi.ok && /मिनट/.test(hindi.errorHi));
});

test('explain: spoken English, honest about the day rule', () => {
  assert.match(
    explainCron(ok('0 9 * * 1-5')),
    /runs at 9:00 AM, on Monday to Friday\./,
  );
  assert.match(explainCron(ok('*/15 * * * *')), /every 15 minutes, every day/);
  assert.match(
    explainCron(ok('*/15 9-17 * * 1-5')),
    /every 15 minutes during the hours 9 AM to 5 PM, on Monday to Friday/,
  );
  assert.match(
    explainCron(ok('0 0 1 */2 *')),
    /every 2 months starting in January/,
  );
  assert.match(
    explainCron(ok('0 0 1 * *')),
    /at 12:00 AM, on day 1 of the month\./,
  );
  assert.match(
    explainCron(ok('30 18 * * 0')),
    /at 6:30 PM, every Sunday\./,
  );
  assert.match(
    explainCron(ok('0 9 1 JAN,APR,JUL,OCT *')),
    /on day 1 of the month, in January, April, July and October\./,
  );
  // Both day fields restricted: either match runs it, said aloud.
  const or = explainCron(ok('0 0 1 * 1'));
  assert.match(or, /on day 1 of the month, and also on Monday/);
  assert.match(or, /either one matches/);
  assert.match(
    explainCron(ok('@daily')),
    /"@daily" means 0 0 \* \* \*\): runs at 12:00 AM, every day/,
  );
  assert.match(
    explainCron(ok('0 9 * * 1-5'), 'en', {
      expression: '0 9 * * 1-5',
      source: 'github',
    }),
    /GitHub Actions this time is UTC/,
  );
  assert.match(
    explainCron(ok('0 9 * * 1-5'), 'en', {
      expression: '0 9 * * 1-5',
      source: 'crontab',
      command: '/usr/bin/backup.sh',
    }),
    /Command: \/usr\/bin\/backup\.sh/,
  );
});

test('explain: Hindi answers for Hindi asks', () => {
  const hindi = explainCron(ok('0 9 * * 1-5'), 'hi');
  assert.match(hindi, /सोमवार से शुक्रवार तक/);
  assert.match(hindi, /सुबह 9:00 बजे चलता है/);
  assert.match(explainCron(ok('0 0 1 * 1'), 'hi'), /कोई एक मिल जाए/);
  assert.match(
    formatCronNextRuns(ok('0 9 * * 1-5'), new Date(2026, 11, 17, 10), 'hi'),
    /अगले run.*शुक्रवार 18 दिसंबर 2026/,
  );
});

test('next runs: weekends, strictly after now, local time', () => {
  // Thursday 17 Dec 2026, 10:00 local.
  const from = new Date(2026, 11, 17, 10, 0);
  const runs = nextCronRuns(ok('0 9 * * 1-5'), from);
  assert.deepEqual(
    runs.map((run) => [run.getDate(), run.getHours()]),
    [
      [18, 9],
      [21, 9],
      [22, 9],
    ],
  );
  // Exactly on a run time: the next run is the following one.
  const onTime = nextCronRuns(ok('0 9 * * *'), new Date(2026, 11, 17, 9, 0));
  assert.equal(onTime[0].getDate(), 18);
  assert.match(
    formatCronNextRuns(ok('0 9 * * 1-5'), from),
    /next runs, in your local time: Friday 18 December 2026 at 9:00 AM, Monday 21 December 2026 at 9:00 AM and Tuesday 22 December 2026 at 9:00 AM\./,
  );
});

test('next runs: month lengths and leap years are exact', () => {
  const monthEnds = nextCronRuns(
    ok('0 0 31 * *'),
    new Date(2027, 0, 30),
  );
  assert.deepEqual(
    monthEnds.map((run) => [run.getMonth() + 1, run.getDate()]),
    [
      [1, 31],
      [3, 31],
      [5, 31],
    ],
  );
  const leapDays = nextCronRuns(ok('0 0 29 2 *'), new Date(2027, 2, 1));
  assert.deepEqual(
    leapDays.map((run) => run.getFullYear()),
    [2028, 2032, 2036],
  );
  assert.ok(leapDays.every((run) => run.getMonth() === 1 && run.getDate() === 29));
});

test('next runs: day-of-month / day-of-week OR, and step AND', () => {
  const from = new Date(2026, 11, 17, 10, 0); // Thursday
  // 1st of the month OR every Monday.
  const orRuns = nextCronRuns(ok('0 0 1 * 1'), from);
  assert.deepEqual(
    orRuns.map((run) => [run.getMonth() + 1, run.getDate()]),
    [
      [12, 21],
      [12, 28],
      [1, 1],
    ],
  );
  // */2 day-of-month is not restricted: odd Mondays only (AND).
  const andRuns = nextCronRuns(ok('0 0 */2 * 1'), from);
  assert.deepEqual(
    andRuns.map((run) => [run.getMonth() + 1, run.getDate()]),
    [
      [12, 21],
      [1, 11],
      [1, 25],
    ],
  );
});

test('next runs: impossible dates and UTC schedules', () => {
  assert.deepEqual(
    nextCronRuns(ok('0 0 30 2 *'), new Date(2027, 0, 1)),
    [],
  );
  assert.match(
    formatCronNextRuns(ok('0 0 30 2 *'), new Date(2027, 0, 1)),
    /never runs in the next twelve years/,
  );
  const utcRuns = nextCronRuns(
    ok('0 9 * * *'),
    new Date(Date.UTC(2026, 11, 17, 10, 0)),
    3,
    'utc',
  );
  assert.deepEqual(
    utcRuns.map((run) => run.toISOString()),
    [
      '2026-12-18T09:00:00.000Z',
      '2026-12-19T09:00:00.000Z',
      '2026-12-20T09:00:00.000Z',
    ],
  );
});

test('extraction: GitHub Actions, crontab, quoted, alias, bare', () => {
  assert.deepEqual(findCronInLine("    - cron: '0 9 * * 1-5'"), {
    expression: '0 9 * * 1-5',
    source: 'github',
  });
  assert.equal(
    findCronInLine('  - cron: "*/30 * * * *"')?.source,
    'github',
  );
  // An invalid GitHub cron is returned so the refusal can name it.
  assert.equal(
    findCronInLine("    - cron: '99 9 * * *'")?.expression,
    '99 9 * * *',
  );
  assert.deepEqual(
    findCronInLine('0 9 * * 1-5 /usr/bin/backup.sh --full'),
    {
      expression: '0 9 * * 1-5',
      source: 'crontab',
      command: '/usr/bin/backup.sh --full',
    },
  );
  assert.equal(
    findCronInLine("const job = '30 18 * * 0';")?.expression,
    '30 18 * * 0',
  );
  assert.deepEqual(findCronInLine('@daily /usr/bin/cleanup'), {
    expression: '@daily',
    source: 'crontab',
    command: '/usr/bin/cleanup',
  });
  assert.equal(findCronInLine('0 9 * * 1-5')?.source, 'plain');
  // Five plain numbers in code are not claimed as a schedule.
  assert.equal(findCronInLine('const xs = [1 2 3 4 5];'), undefined);
  assert.equal(findCronInLine('const total = a + b;'), undefined);
  // Cursor picks the nearer of two quoted crons.
  const line = "a = '0 9 * * *'; b = '30 18 * * 0';";
  assert.equal(
    findCronInLine(line, line.indexOf('30 18'))?.expression,
    '30 18 * * 0',
  );
  assert.equal(findCronInSelection('0 9 * * 1-5')?.expression, '0 9 * * 1-5');
  assert.equal(
    findCronInSelection("schedule:\n  - cron: '0 9 * * 1'")?.source,
    'github',
  );
});

test('phrases: explain, dictated, next runs, Hindi', () => {
  assert.deepEqual(parseVoiceCommand('explain this cron'), {
    type: 'explainCron',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('explain cron 0 9 * * 1-5'), {
    type: 'explainCron',
    expression: '0 9 * * 1-5',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('explain cron zero nine star star monday to friday'),
    {
      type: 'explainCron',
      expression: '0 9 * * monday-friday',
      language: 'en',
    },
  );
  assert.deepEqual(parseVoiceCommand('explain cron @daily'), {
    type: 'explainCron',
    expression: '@daily',
    language: 'en',
  });
  // Out-of-range dictated fields are claimed, then refused by name.
  assert.deepEqual(parseVoiceCommand('explain cron 99 9 * * *'), {
    type: 'explainCron',
    expression: '99 9 * * *',
    language: 'en',
  });
  assert.deepEqual(parseVoiceCommand('when does this cron run next'), {
    type: 'cronNextRuns',
    language: 'en',
  });
  assert.deepEqual(
    parseVoiceCommand('when does cron 0 9 * * 1-5 run next'),
    {
      type: 'cronNextRuns',
      expression: '0 9 * * 1-5',
      language: 'en',
    },
  );
  assert.deepEqual(parseVoiceCommand('cron samjhao'), {
    type: 'explainCron',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('क्रॉन समझाओ'), {
    type: 'explainCron',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('yeh cron agli baar kab chalega'), {
    type: 'cronNextRuns',
    language: 'hi',
  });
  assert.deepEqual(parseVoiceCommand('cron samjhao 0 9 * * 1-5'), {
    type: 'explainCron',
    expression: '0 9 * * 1-5',
    language: 'hi',
  });
  assert.equal(dictatedCron('twenty five nine star star star'), '25 9 * * *');
  assert.equal(dictatedCron('please explain it nicely'), undefined);
  assert.equal(dictatedCron('0 9 * *'), undefined);
});

test('phrases: negations refused, neighbours not hijacked', () => {
  for (const phrase of [
    'do not explain this cron',
    'never explain this cron',
    'cron mat samjhao',
    'क्रॉन मत समझाओ',
  ]) {
    assert.equal(parseVoiceCommand(phrase).type, 'unknown', phrase);
  }
  assert.equal(parseVoiceCommand('explain this regex').type, 'explainRegex');
  assert.notEqual(parseVoiceCommand('explain this function').type, 'explainCron');
  assert.notEqual(parseVoiceCommand('explain this error').type, 'explainCron');
  assert.notEqual(
    parseVoiceCommand('explain this cron with ai').type,
    'explainCron',
  );
  assert.notEqual(
    parseVoiceCommand('explain cron jobs to me').type,
    'explainCron',
  );
});

test('help: cron phrases listed, overview stays under the cap', () => {
  const topic = formatHelp('cron');
  assert.match(topic, /explain this cron/);
  assert.match(topic, /when does this cron run next/);
  assert.ok(topic.length < 500, `topic help is ${topic.length} chars`);
  assert.ok(formatHelp().length < 500, 'overview under 500');
});
