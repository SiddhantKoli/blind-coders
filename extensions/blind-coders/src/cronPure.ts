/**
 * Cron explainer — pure TypeScript, no VS Code dependency.
 *
 * Parses the standard 5-field cron expression (minute hour
 * day-of-month month day-of-week) plus the @hourly/@daily/@weekly/
 * @monthly/@yearly/@reboot aliases, explains it in spoken English
 * or Hindi, and computes the next run times from an injected "now"
 * so tests are deterministic. Lists, ranges, steps and JAN-DEC /
 * SUN-SAT names are supported; anything else (a 6th seconds field,
 * Quartz "?", "L", "W", "#") is refused naming the field and why,
 * never silently misread.
 *
 * Day matching follows classic cron: when BOTH day-of-month and
 * day-of-week are restricted (neither starts with "*"), the job
 * runs when EITHER matches; otherwise both must match. The
 * explanation says this out loud, because it surprises everyone.
 *
 * Next runs are computed by walking local calendar days (so month
 * lengths and leap years are exact) and are spoken in local time.
 * GitHub Actions schedules are UTC, so a cron found on a
 * "cron:" line is computed in UTC and converted for speaking.
 * DST: a wall-clock time that does not exist on a spring-forward
 * day is skipped; an ambiguous fall-back time uses the first
 * occurrence the platform picks. Cron daemons vary here, and the
 * spoken answer names the timezone so nothing is implied.
 */

export type CronLanguage = 'en' | 'hi';

export interface CronField {
  /** The field exactly as written, e.g. "1-5" or "*\/15". */
  raw: string;
  /** Sorted matching values (day-of-week normalised: 7 -> 0). */
  values: number[];
  /** True when the field does not start with "*" (cron's rule). */
  restricted: boolean;
}

export interface CronSchedule {
  /** The expression as written (alias kept, e.g. "@daily"). */
  expression: string;
  /** The 5-field form the alias stands for, when an alias was used. */
  expanded?: string;
  /** @reboot: runs at startup, no clock schedule at all. */
  reboot: boolean;
  minute: CronField;
  hour: CronField;
  dayOfMonth: CronField;
  month: CronField;
  dayOfWeek: CronField;
}

export type CronParse =
  | { ok: true; schedule: CronSchedule }
  | { ok: false; error: string; errorHi: string };

const MONTH_NAMES = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
];
const DOW_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const ALIASES: Record<string, string> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
  '@yearly': '0 0 1 1 *',
};

interface FieldSpec {
  label: string;
  labelHi: string;
  min: number;
  max: number;
  names?: string[];
  /** Day-of-week also accepts 7 for Sunday. */
  extraMax?: number;
}

const SPECS: FieldSpec[] = [
  { label: 'minute', labelHi: 'मिनट', min: 0, max: 59 },
  { label: 'hour', labelHi: 'घंटा', min: 0, max: 23 },
  { label: 'day of month', labelHi: 'महीने का दिन', min: 1, max: 31 },
  { label: 'month', labelHi: 'महीना', min: 1, max: 12, names: MONTH_NAMES },
  {
    label: 'day of week',
    labelHi: 'हफ़्ते का दिन',
    min: 0,
    max: 6,
    names: DOW_NAMES,
    extraMax: 7,
  },
];

function fail(error: string, errorHi: string): CronParse {
  return { ok: false, error, errorHi };
}

/** One endpoint of a range / single value: a number or a name. */
function parseEndpoint(
  token: string,
  spec: FieldSpec,
): { value: number } | { error: string; errorHi: string } {
  const lower = token.toLowerCase();
  if (spec.names) {
    const named = spec.names.indexOf(lower.slice(0, 3));
    if (named >= 0 && /^[a-z]+$/.test(lower)) {
      // Full names ("monday", "january") work; a longer word that
      // merely starts with a name ("marchx") does not.
      const full: Record<string, string[]> = {
        jan: ['jan', 'january'], feb: ['feb', 'february'],
        mar: ['mar', 'march'], apr: ['apr', 'april'],
        may: ['may'], jun: ['jun', 'june'], jul: ['jul', 'july'],
        aug: ['aug', 'august'], sep: ['sep', 'sept', 'september'],
        oct: ['oct', 'october'], nov: ['nov', 'november'],
        dec: ['dec', 'december'],
        sun: ['sun', 'sunday'], mon: ['mon', 'monday'],
        tue: ['tue', 'tues', 'tuesday'], wed: ['wed', 'wednesday'],
        thu: ['thu', 'thur', 'thurs', 'thursday'],
        fri: ['fri', 'friday'], sat: ['sat', 'saturday'],
      };
      if (full[spec.names[named]]?.includes(lower)) {
        return { value: spec.min + named };
      }
    }
  }
  if (!/^\d+$/.test(token)) {
    const hint = spec.names
      ? ` Use a number from ${spec.min} to ${spec.max}, or a name like ${spec.names[spec.min === 1 ? 0 : 1].toUpperCase()}.`
      : '';
    const hintHi = spec.names
      ? ` ${spec.min} से ${spec.max} तक का नंबर या ${spec.names[spec.min === 1 ? 0 : 1].toUpperCase()} जैसा नाम लिखिए।`
      : '';
    return {
      error: `the ${spec.label} field has "${token}", which is not a number${spec.names ? ' or a known name' : ''}.${hint}`,
      errorHi: `${spec.labelHi} वाले हिस्से में "${token}" है, जो नंबर${spec.names ? ' या जाना-पहचाना नाम' : ''} नहीं है।${hintHi}`,
    };
  }
  const value = Number(token);
  const hardMax = spec.extraMax ?? spec.max;
  if (value < spec.min || value > hardMax) {
    return {
      error: `the ${spec.label} field has ${value}, but ${spec.label} must be from ${spec.min} to ${spec.max}${spec.extraMax ? ` (or ${spec.extraMax} for Sunday)` : ''}.`,
      errorHi: `${spec.labelHi} वाले हिस्से में ${value} है, लेकिन ${spec.labelHi} ${spec.min} से ${spec.max} तक ही हो सकता है${spec.extraMax ? ` (रविवार के लिए ${spec.extraMax} भी चलता है)` : ''}।`,
    };
  }
  return { value };
}

function parseField(
  raw: string,
  spec: FieldSpec,
): { field: CronField } | { error: string; errorHi: string } {
  // Known names first: JUL and WED contain L/W but are not Quartz.
  const withoutNames = raw.replace(
    /january|february|march|april|june|july|august|september|october|november|december|sunday|monday|tuesday|wednesday|thursday|friday|saturday|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|sun|mon|tue|wed|thu|fri|sat/gi,
    '',
  );
  if (/[?LW#]/.test(withoutNames)) {
    return {
      error: `the ${spec.label} field uses "${raw}": "?", "L", "W" and "#" are Quartz extensions this explainer does not support. Standard cron uses numbers, names, "*", ranges, lists and steps.`,
      errorHi: `${spec.labelHi} वाले हिस्से में "${raw}" है: "?", "L", "W" और "#" Quartz के हैं, जो यहाँ नहीं चलते। आम cron में नंबर, नाम, "*", range, list और step होते हैं।`,
    };
  }
  const values = new Set<number>();
  for (const item of raw.split(',')) {
    if (item === '') {
      return {
        error: `the ${spec.label} field "${raw}" has an empty item in its list (a stray comma).`,
        errorHi: `${spec.labelHi} वाले हिस्से "${raw}" की list में खाली जगह है (फ़ालतू comma)।`,
      };
    }
    const slash = item.split('/');
    if (slash.length > 2 || slash.some((part) => part === '')) {
      return {
        error: `the ${spec.label} field has "${item}", which is not a valid step form like "*/15" or "9-17/2".`,
        errorHi: `${spec.labelHi} वाले हिस्से में "${item}" है, जो "*/15" या "9-17/2" जैसा सही step नहीं है।`,
      };
    }
    let step = 1;
    if (slash.length === 2) {
      if (!/^\d+$/.test(slash[1]) || Number(slash[1]) === 0) {
        return {
          error: `the ${spec.label} field has step "${slash[1]}" in "${item}": a step must be a whole number of 1 or more.`,
          errorHi: `${spec.labelHi} वाले हिस्से में "${item}" का step "${slash[1]}" है: step 1 या उससे बड़ा पूरा नंबर होना चाहिए।`,
        };
      }
      step = Number(slash[1]);
    }
    const base = slash[0];
    let lo: number;
    let hi: number;
    if (base === '*') {
      lo = spec.min;
      hi = spec.max;
    } else if (base.includes('-')) {
      const parts = base.split('-');
      if (parts.length !== 2 || parts.some((part) => part === '')) {
        return {
          error: `the ${spec.label} field has "${item}", which is not a valid range like "1-5".`,
          errorHi: `${spec.labelHi} वाले हिस्से में "${item}" है, जो "1-5" जैसी सही range नहीं है।`,
        };
      }
      const from = parseEndpoint(parts[0], spec);
      if ('error' in from) {
        return from;
      }
      const to = parseEndpoint(parts[1], spec);
      if ('error' in to) {
        return to;
      }
      lo = from.value;
      hi = to.value;
      if (lo > hi) {
        return {
          error: `the ${spec.label} field range "${base}" runs backwards (${lo} to ${hi}); cron ranges cannot wrap around.`,
          errorHi: `${spec.labelHi} वाले हिस्से की range "${base}" उलटी है (${lo} से ${hi}); cron range घूमकर नहीं आती।`,
        };
      }
    } else {
      const single = parseEndpoint(base, spec);
      if ('error' in single) {
        return single;
      }
      lo = single.value;
      // "2/5" means 2, 7, 12, … up to the field maximum.
      hi = slash.length === 2 ? (spec.extraMax ?? spec.max) : lo;
      if (lo === 7 && spec.extraMax === 7 && slash.length === 2) {
        hi = 7;
      }
    }
    for (let value = lo; value <= hi; value += step) {
      values.add(spec.extraMax === 7 && value === 7 ? 0 : value);
    }
  }
  return {
    field: {
      raw,
      values: [...values].sort((a, b) => a - b),
      restricted: !raw.startsWith('*'),
    },
  };
}

/** Parse a cron expression; invalid input names the field and why. */
export function parseCron(expression: string): CronParse {
  const text = expression.trim().replace(/^['"]|['"]$/g, '').trim();
  if (!text) {
    return fail('that cron expression is empty.', 'यह cron खाली है।');
  }
  const lower = text.toLowerCase();
  if (lower === '@reboot') {
    const star: CronField = { raw: '*', values: [], restricted: false };
    return {
      ok: true,
      schedule: {
        expression: text,
        reboot: true,
        minute: star, hour: star, dayOfMonth: star,
        month: star, dayOfWeek: star,
      },
    };
  }
  let expanded: string | undefined;
  let fieldsText = text;
  if (text.startsWith('@')) {
    expanded = ALIASES[lower];
    if (!expanded) {
      return fail(
        `"${text}" is not a cron alias I know. The aliases are @hourly, @daily, @weekly, @monthly, @yearly and @reboot.`,
        `"${text}" ऐसा cron alias नहीं है जो मैं जानता हूँ। Alias हैं @hourly, @daily, @weekly, @monthly, @yearly और @reboot।`,
      );
    }
    fieldsText = expanded;
  }
  const parts = fieldsText.split(/\s+/);
  if (parts.length !== 5) {
    const extra =
      parts.length === 6
        ? ' Six fields usually means a seconds field first, which standard cron does not have.'
        : parts.length === 7
          ? ' Seven fields usually means seconds and year fields, which standard cron does not have.'
          : '';
    const extraHi =
      parts.length === 6
        ? ' छह हिस्से आम तौर पर पहले seconds का मतलब है, जो आम cron में नहीं होता।'
        : parts.length === 7
          ? ' सात हिस्से आम तौर पर seconds और year का मतलब है, जो आम cron में नहीं होते।'
          : '';
    return fail(
      `a cron expression has 5 fields (minute hour day-of-month month day-of-week), but "${text}" has ${parts.length}.${extra}`,
      `cron में 5 हिस्से होते हैं (मिनट घंटा महीने-का-दिन महीना हफ़्ते-का-दिन), लेकिन "${text}" में ${parts.length} हैं।${extraHi}`,
    );
  }
  const parsed: CronField[] = [];
  for (let index = 0; index < 5; index += 1) {
    const result = parseField(parts[index], SPECS[index]);
    if ('error' in result) {
      return fail(result.error, result.errorHi);
    }
    parsed.push(result.field);
  }
  return {
    ok: true,
    schedule: {
      expression: text,
      expanded,
      reboot: false,
      minute: parsed[0],
      hour: parsed[1],
      dayOfMonth: parsed[2],
      month: parsed[3],
      dayOfWeek: parsed[4],
    },
  };
}

export interface FoundCron {
  expression: string;
  /** 'github' lines are UTC; 'crontab' may carry a command. */
  source: 'github' | 'crontab' | 'plain';
  /** The command after the schedule on a crontab line, if any. */
  command?: string;
}

const FIELD_TOKEN = /^[0-9A-Za-z*][0-9A-Za-z*,/-]*$/;

/** Does this token look like one cron field (not a plain word)? */
function looksLikeField(token: string): boolean {
  return (
    FIELD_TOKEN.test(token) &&
    (/[0-9*]/.test(token) ||
      /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|sun|mon|tue|wed|thu|fri|sat)$/i.test(
        token,
      ))
  );
}

/**
 * Find the cron expression on a line: a GitHub Actions
 * "- cron: '0 9 * * 1-5'" line, a quoted expression, an @alias, or
 * five bare fields (a crontab line, with the command after them).
 * With a cursor column, the candidate at or nearest the cursor
 * wins. An explicitly-written but invalid cron (on a cron: line,
 * or quoted) is still returned, so the refusal can name the bad
 * field instead of pretending nothing is there.
 */
export function findCronInLine(
  line: string,
  cursorColumn?: number,
): FoundCron | undefined {
  const github = /\bcron\s*:\s*(?:'([^']*)'|"([^"]*)"|(\S+(?:\s+\S+){0,6}))/.exec(
    line,
  );
  if (github) {
    const expression = (github[1] ?? github[2] ?? github[3] ?? '').trim();
    if (expression) {
      return { expression, source: 'github' };
    }
  }
  const candidates: Array<FoundCron & { start: number; end: number }> = [];
  for (const match of line.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)) {
    const inner = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    const tokens = inner.split(/\s+/);
    if (
      inner.startsWith('@') ||
      (tokens.length >= 5 && tokens.slice(0, 5).every(looksLikeField))
    ) {
      candidates.push({
        expression: inner,
        source: 'plain',
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }
  const alias = /@(hourly|daily|weekly|monthly|yearly|reboot)\b/i.exec(line);
  if (alias) {
    candidates.push({
      expression: alias[0],
      source: 'crontab',
      command: line.slice(alias.index + alias[0].length).trim() || undefined,
      start: alias.index,
      end: alias.index + alias[0].length,
    });
  }
  // Five bare fields in a row; whatever follows is the command.
  const tokenMatches = [...line.matchAll(/\S+/g)];
  for (let index = 0; index + 5 <= tokenMatches.length; index += 1) {
    const five = tokenMatches.slice(index, index + 5);
    if (!five.every((token) => looksLikeField(token[0]))) {
      continue;
    }
    // A bare run must contain a star, step, range, list or name —
    // five plain numbers in code are not claimed as a schedule.
    if (!five.some((token) => /[*\/,-]/.test(token[0]) || /[A-Za-z]/.test(token[0]))) {
      continue;
    }
    const start = five[0].index;
    const end = five[4].index + five[4][0].length;
    const rest = line.slice(end).trim();
    candidates.push({
      expression: five.map((token) => token[0]).join(' '),
      source: rest ? 'crontab' : 'plain',
      command: rest || undefined,
      start,
      end,
    });
    break;
  }
  if (candidates.length === 0) {
    return undefined;
  }
  const column = cursorColumn ?? 0;
  candidates.sort((a, b) => {
    const distance = (c: { start: number; end: number }): number =>
      column >= c.start && column <= c.end
        ? 0
        : Math.min(Math.abs(column - c.start), Math.abs(column - c.end));
    return distance(a) - distance(b);
  });
  const { expression, source, command } = candidates[0];
  return { expression, source, command };
}

/**
 * The cron in a selection: the whole selection when it is one
 * expression, else the first line that holds one.
 */
export function findCronInSelection(text: string): FoundCron | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return undefined;
  }
  const tokens = trimmed.replace(/^['"`]|['"`]$/g, '').split(/\s+/);
  if (
    trimmed.startsWith('@') ||
    (tokens.length >= 5 && tokens.slice(0, 5).every(looksLikeField))
  ) {
    return findCronInLine(trimmed.split('\n')[0]);
  }
  for (const line of trimmed.split('\n')) {
    const found = findCronInLine(line);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/**
 * Next `count` run times strictly after `from`. Days are walked on
 * the calendar (month lengths and leap years exact); `timezone`
 * 'utc' interprets the schedule in UTC (GitHub Actions) and the
 * returned Dates are real instants, ready to speak in local time.
 * An impossible schedule (30 February) returns fewer than `count`
 * after searching twelve years.
 */
export function nextCronRuns(
  schedule: CronSchedule,
  from: Date,
  count = 3,
  timezone: 'local' | 'utc' = 'local',
): Date[] {
  if (schedule.reboot || count <= 0) {
    return [];
  }
  const utc = timezone === 'utc';
  const year = utc ? from.getUTCFullYear() : from.getFullYear();
  const month = utc ? from.getUTCMonth() : from.getMonth();
  const date = utc ? from.getUTCDate() : from.getDate();
  const times: Array<[number, number]> = [];
  for (const hour of schedule.hour.values) {
    for (const minute of schedule.minute.values) {
      times.push([hour, minute]);
    }
  }
  times.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const runs: Date[] = [];
  const maxDays = 366 * 12;
  for (let offset = 0; offset <= maxDays && runs.length < count; offset += 1) {
    const day = utc
      ? new Date(Date.UTC(year, month, date + offset))
      : new Date(year, month, date + offset);
    const dayMonth = (utc ? day.getUTCMonth() : day.getMonth()) + 1;
    if (!schedule.month.values.includes(dayMonth)) {
      continue;
    }
    const dayOfMonth = utc ? day.getUTCDate() : day.getDate();
    const dayOfWeek = utc ? day.getUTCDay() : day.getDay();
    const domMatch = schedule.dayOfMonth.values.includes(dayOfMonth);
    const dowMatch = schedule.dayOfWeek.values.includes(dayOfWeek);
    const dayMatches =
      schedule.dayOfMonth.restricted && schedule.dayOfWeek.restricted
        ? domMatch || dowMatch
        : domMatch && dowMatch;
    if (!dayMatches) {
      continue;
    }
    const y = utc ? day.getUTCFullYear() : day.getFullYear();
    const m = utc ? day.getUTCMonth() : day.getMonth();
    for (const [hour, minute] of times) {
      const candidate = utc
        ? new Date(Date.UTC(y, m, dayOfMonth, hour, minute))
        : new Date(y, m, dayOfMonth, hour, minute);
      if (!utc && candidate.getHours() !== hour) {
        // A wall-clock time skipped by spring-forward DST does not
        // exist that day; do not invent a shifted run.
        continue;
      }
      if (candidate.getTime() > from.getTime()) {
        runs.push(candidate);
        if (runs.length >= count) {
          break;
        }
      }
    }
  }
  return runs;
}

const WEEKDAYS_EN = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];
const WEEKDAYS_HI = [
  'रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार',
];
const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTHS_HI = [
  'जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून',
  'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर',
];

function clock(hour: number, minute: number, language: CronLanguage): string {
  const suffix =
    language === 'hi'
      ? hour < 12
        ? 'सुबह'
        : hour < 17
          ? 'दोपहर'
          : hour < 21
            ? 'शाम'
            : 'रात'
      : hour < 12
        ? 'AM'
        : 'PM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  const minutes = String(minute).padStart(2, '0');
  return language === 'hi'
    ? `${suffix} ${hour12}:${minutes} बजे`
    : `${hour12}:${minutes} ${suffix}`;
}

function hourName(hour: number, language: CronLanguage): string {
  return clock(hour, 0, language).replace(':00', '');
}

/** Join spoken items: "a, b and c", capped with a count. */
function joinSpoken(items: string[], language: CronLanguage): string {
  const cap = 8;
  const shown = items.slice(0, cap);
  const rest = items.length - shown.length;
  const and = language === 'hi' ? 'और' : 'and';
  let joined: string;
  if (shown.length === 1) {
    joined = shown[0];
  } else {
    joined = `${shown.slice(0, -1).join(', ')} ${and} ${shown[shown.length - 1]}`;
  }
  if (rest > 0) {
    joined +=
      language === 'hi' ? `, और ${rest} और` : `, and ${rest} more`;
  }
  return joined;
}

type FieldKind = 'minute' | 'hour' | 'dayOfMonth' | 'month' | 'dayOfWeek';

function valueName(
  kind: FieldKind,
  value: number,
  language: CronLanguage,
): string {
  if (kind === 'month') {
    return language === 'hi' ? MONTHS_HI[value - 1] : MONTHS_EN[value - 1];
  }
  if (kind === 'dayOfWeek') {
    return language === 'hi' ? WEEKDAYS_HI[value] : WEEKDAYS_EN[value];
  }
  if (kind === 'hour') {
    return hourName(value, language);
  }
  return String(value);
}

/**
 * Describe one field from its written form: "*", a step, a range,
 * a list — each spoken as written so nothing is paraphrased wrong.
 */
function describeField(
  field: CronField,
  kind: FieldKind,
  language: CronLanguage,
): string {
  const hi = language === 'hi';
  if (field.raw === '*') {
    return hi ? 'हर' : 'every';
  }
  const items = field.raw.split(',').map((item) => {
    const [base, stepText] = item.split('/');
    const step = stepText ? Number(stepText) : undefined;
    let core: string;
    if (base === '*') {
      core = hi ? 'हर' : 'every';
    } else if (base.includes('-')) {
      const [fromText, toText] = base.split('-');
      const from = parseEndpoint(fromText, SPECS[
        ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'].indexOf(kind)
      ]);
      const to = parseEndpoint(toText, SPECS[
        ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'].indexOf(kind)
      ]);
      const fromValue = 'value' in from ? from.value : 0;
      const toValue = 'value' in to ? to.value : 0;
      core = hi
        ? `${valueName(kind, kind === 'dayOfWeek' && fromValue === 7 ? 0 : fromValue, language)} से ${valueName(kind, kind === 'dayOfWeek' && toValue === 7 ? 0 : toValue, language)} तक`
        : `${valueName(kind, kind === 'dayOfWeek' && fromValue === 7 ? 0 : fromValue, language)} to ${valueName(kind, kind === 'dayOfWeek' && toValue === 7 ? 0 : toValue, language)}`;
    } else {
      const single = parseEndpoint(base, SPECS[
        ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'].indexOf(kind)
      ]);
      const value = 'value' in single ? single.value : 0;
      core = valueName(
        kind,
        kind === 'dayOfWeek' && value === 7 ? 0 : value,
        language,
      );
    }
    if (step !== undefined) {
      if (base === '*') {
        return hi ? `हर ${step}` : `every ${step}`;
      }
      const unit = hi
        ? { minute: 'मिनट', hour: 'घंटे', dayOfMonth: 'दिन', month: 'महीने', dayOfWeek: 'दिन' }[kind]
        : { minute: 'minutes', hour: 'hours', dayOfMonth: 'days', month: 'months', dayOfWeek: 'days' }[kind];
      return hi
        ? `${core} से शुरू करके हर ${step} ${unit}`
        : `${core}, every ${step} ${unit}`;
    }
    return core;
  });
  return joinSpoken(items, language);
}

function isEvery(field: CronField): boolean {
  return field.raw === '*';
}

function isSingle(field: CronField): boolean {
  return field.values.length === 1 && !field.raw.includes('/');
}

function timeClause(schedule: CronSchedule, language: CronLanguage): string {
  const hi = language === 'hi';
  const { minute, hour } = schedule;
  if (isSingle(minute) && isSingle(hour)) {
    const at = clock(hour.values[0], minute.values[0], language);
    return hi ? at : `at ${at}`;
  }
  if (isSingle(minute) && isEvery(hour)) {
    return hi
      ? `हर घंटे के मिनट ${minute.values[0]} पर`
      : `at minute ${minute.values[0]} of every hour`;
  }
  if (isEvery(minute) && isEvery(hour)) {
    return hi ? 'हर मिनट' : 'every minute';
  }
  if (minute.raw.startsWith('*/') && isEvery(hour)) {
    const step = minute.raw.slice(2);
    return hi ? `हर ${step} मिनट में` : `every ${step} minutes`;
  }
  if (isEvery(minute) && isSingle(hour)) {
    const at = clock(hour.values[0], 0, language);
    return hi
      ? `${at} वाले घंटे में हर मिनट`
      : `every minute of the ${hourName(hour.values[0], language)} hour`;
  }
  const minutePart = describeField(minute, 'minute', language);
  const hourPart = describeField(hour, 'hour', language);
  if (minute.raw.startsWith('*/')) {
    const step = minute.raw.slice(2);
    return hi
      ? `घंटा ${hourPart} में हर ${step} मिनट`
      : `every ${step} minutes during the hours ${hourPart}`;
  }
  if (isSingle(hour)) {
    return hi
      ? `${hourName(hour.values[0], language)} वाले घंटे के मिनट ${minutePart} पर`
      : `at minute ${minutePart} of the ${hourName(hour.values[0], language)} hour`;
  }
  if (hi) {
    return `मिनट ${minutePart}, घंटा ${hourPart} पर`;
  }
  return `at minute ${minutePart}, in the hours ${hourPart}`;
}

function dayClause(schedule: CronSchedule, language: CronLanguage): string {
  const hi = language === 'hi';
  const dom = schedule.dayOfMonth;
  const dow = schedule.dayOfWeek;
  if (isEvery(dom) && isEvery(dow)) {
    return hi ? 'हर दिन' : 'every day';
  }
  if (isEvery(dom)) {
    if (dow.raw.startsWith('*/')) {
      const step = dow.raw.slice(2);
      return hi
        ? `हफ़्ते के हर ${step}वें दिन (रविवार से गिनकर)`
        : `every ${step} days of the week, counting from Sunday`;
    }
    const days = describeField(dow, 'dayOfWeek', language);
    if (isSingle(dow)) {
      return hi ? `हर ${days}` : `every ${days}`;
    }
    return hi ? `${days}` : `on ${days}`;
  }
  if (isEvery(dow)) {
    if (dom.raw.startsWith('*/')) {
      const step = dom.raw.slice(2);
      return hi
        ? `महीने के हर ${step}वें दिन (दिन 1 से गिनकर)`
        : `every ${step} days of the month, counting from day 1`;
    }
    const days = describeField(dom, 'dayOfMonth', language);
    return hi
      ? `महीने के दिन ${days} को`
      : `on day ${days} of the month`;
  }
  if (dom.restricted && dow.restricted) {
    const domPart = describeField(dom, 'dayOfMonth', language);
    const dowPart = describeField(dow, 'dayOfWeek', language);
    return hi
      ? `महीने के दिन ${domPart} को, और ${dowPart} को भी — दोनों हिस्से तय हैं, इसलिए cron तब चलता है जब दोनों में से कोई एक मिल जाए`
      : `on day ${domPart} of the month, and also on ${dowPart} — both day fields are set, so cron runs when either one matches`;
  }
  // One side is a step over "*" (e.g. */2): both must match.
  const domPart = isEvery(dom)
    ? hi
      ? 'हर दिन'
      : 'every day'
    : describeField(dom, 'dayOfMonth', language);
  const dowPart = isEvery(dow)
    ? hi
      ? 'हर दिन'
      : 'every day'
    : describeField(dow, 'dayOfWeek', language);
  return hi
    ? `महीने का दिन ${domPart} और हफ़्ते का दिन ${dowPart}, दोनों मिलने पर`
    : `when day of month is ${domPart} and day of week is ${dowPart}`;
}

function monthClause(schedule: CronSchedule, language: CronLanguage): string {
  if (isEvery(schedule.month)) {
    return '';
  }
  if (schedule.month.raw.startsWith('*/')) {
    const step = schedule.month.raw.slice(2);
    return language === 'hi'
      ? `जनवरी से शुरू करके हर ${step} महीने में`
      : `every ${step} months starting in January`;
  }
  const months = describeField(schedule.month, 'month', language);
  return language === 'hi' ? `${months} में` : `in ${months}`;
}

/**
 * Spoken explanation of a parsed schedule. `source` 'github' adds
 * the UTC warning; a crontab command is read back (capped).
 */
export function explainCron(
  schedule: CronSchedule,
  language: CronLanguage = 'en',
  found?: FoundCron,
): string {
  const hi = language === 'hi';
  if (schedule.reboot) {
    return hi
      ? `Cron "@reboot": मशीन शुरू होने पर एक बार चलता है। इसका कोई घड़ी वाला schedule नहीं है, इसलिए अगले run का समय नहीं होता।`
      : `Cron "@reboot": runs once when the machine starts up. It has no clock schedule, so there are no next run times.`;
  }
  const aliasNote = schedule.expanded
    ? hi
      ? ` ("${schedule.expression}" का मतलब है ${schedule.expanded})`
      : ` ("${schedule.expression}" means ${schedule.expanded})`
    : '';
  const time = timeClause(schedule, language);
  const day = dayClause(schedule, language);
  const month = monthClause(schedule, language);
  let sentence: string;
  if (hi) {
    sentence = `Cron "${schedule.expression}"${aliasNote}: ${month ? `${month} ` : ''}${day} ${time} चलता है।`;
  } else {
    sentence = `Cron "${schedule.expression}"${aliasNote}: runs ${time}, ${day}${month ? `, ${month}` : ''}.`;
  }
  if (found?.source === 'github') {
    sentence += hi
      ? ' GitHub Actions में यह समय UTC होता है, आपके local समय में नहीं।'
      : ' In GitHub Actions this time is UTC, not your local time.';
  }
  if (found?.command) {
    const command =
      found.command.length > 80
        ? `${found.command.slice(0, 80)}…`
        : found.command;
    sentence += hi ? ` Command: ${command}` : ` Command: ${command}`;
  }
  return sentence;
}

/** Refusal for an invalid expression, naming the field and why. */
export function formatCronInvalid(
  expression: string,
  parsed: Extract<CronParse, { ok: false }>,
  language: CronLanguage = 'en',
): string {
  return language === 'hi'
    ? `यह cron सही नहीं है: ${parsed.errorHi}`
    : `That cron is not valid: ${parsed.error}`;
}

export function formatCronNotFound(language: CronLanguage = 'en'): string {
  return language === 'hi'
    ? 'Cursor के पास कोई cron नहीं मिला। किसी cron वाली line पर जाइए, जैसे "0 9 * * 1-5" या GitHub Actions की "- cron:" वाली line, या बोलिए "explain cron 0 9 * * 1-5"।'
    : 'I found no cron near the cursor. Go to a line with a cron expression, like "0 9 * * 1-5" or a GitHub Actions "- cron:" line, or say "explain cron 0 9 * * 1-5".';
}

export function formatCronNoEditor(language: CronLanguage = 'en'): string {
  return language === 'hi'
    ? 'कोई file खुली नहीं है, इसलिए cursor के पास का cron नहीं पढ़ सकता। पहले file खोलिए, या बोलिए "explain cron 0 9 * * 1-5"।'
    : 'No file is open, so I cannot read a cron at the cursor. Open a file first, or say "explain cron 0 9 * * 1-5".';
}

function formatRunTime(run: Date, language: CronLanguage): string {
  const weekday =
    language === 'hi'
      ? WEEKDAYS_HI[run.getDay()]
      : WEEKDAYS_EN[run.getDay()];
  const month =
    language === 'hi'
      ? MONTHS_HI[run.getMonth()]
      : MONTHS_EN[run.getMonth()];
  const at = clock(run.getHours(), run.getMinutes(), language);
  return language === 'hi'
    ? `${weekday} ${run.getDate()} ${month} ${run.getFullYear()}, ${at}`
    : `${weekday} ${run.getDate()} ${month} ${run.getFullYear()} at ${at}`;
}

/**
 * Spoken next runs. Times are the user's local time; a GitHub
 * Actions schedule is computed in UTC and converted, and the
 * answer says so.
 */
export function formatCronNextRuns(
  schedule: CronSchedule,
  from: Date,
  language: CronLanguage = 'en',
  found?: FoundCron,
  count = 3,
): string {
  const hi = language === 'hi';
  if (schedule.reboot) {
    return explainCron(schedule, language, found);
  }
  const github = found?.source === 'github';
  const runs = nextCronRuns(
    schedule,
    from,
    count,
    github ? 'utc' : 'local',
  );
  if (runs.length === 0) {
    return hi
      ? `Cron "${schedule.expression}" अगले बारह साल में कभी नहीं चलता — शायद तारीख़ ही नामुमकिन है, जैसे 30 फ़रवरी।`
      : `Cron "${schedule.expression}" never runs in the next twelve years — the date may be impossible, like 30 February.`;
  }
  const list = joinSpoken(
    runs.map((run) => formatRunTime(run, language)),
    language,
  );
  const fewer =
    runs.length < count
      ? hi
        ? ` अगले बारह साल में सिर्फ़ ${runs.length} run मिले।`
        : ` Only ${runs.length} runs exist in the next twelve years.`
      : '';
  if (hi) {
    return `Cron "${schedule.expression}" के अगले run, आपके local समय में${github ? ' (GitHub Actions का UTC schedule बदलकर)' : ''}: ${list}।${fewer}`;
  }
  return `Cron "${schedule.expression}" next runs, in your local time${github ? ' (converted from the GitHub Actions UTC schedule)' : ''}: ${list}.${fewer}`;
}
