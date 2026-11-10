import { z } from 'zod';

export const REPEAT_UNITS = ['day', 'week', 'month', 'year'] as const;
export type RepeatUnit = (typeof REPEAT_UNITS)[number];

export const REPEAT_FROM = ['schedule', 'completion'] as const;
export type RepeatFrom = (typeof REPEAT_FROM)[number];

export interface Repeat {
  unit: RepeatUnit;
  /** Every N units. */
  interval: number;
  /** Weekly schedules only: days of the week, 0 = Sunday. Omitted means the due date's weekday. */
  weekdays?: number[];
  /**
   * `schedule`: fixed dates counted from the due date (take out the trash every Sunday).
   * `completion`: counted from when the todo is completed (change the filter 30 days after).
   */
  from: RepeatFrom;
  /** IANA time zone the schedule runs in, so 09:00 stays 09:00 across DST changes. */
  tz: string;
}

/** Canonical name of an IANA time zone, or null if it isn't one. */
function canonicalTimeZone(tz: string): string | null {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export const repeatSchema = z
  .strictObject({
    unit: z.enum(REPEAT_UNITS),
    interval: z.number().int().min(1).max(999).default(1),
    weekdays: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b))
      .optional(),
    from: z.enum(REPEAT_FROM).default('schedule'),
    tz: z.string().transform((tz, ctx) => {
      const canonical = canonicalTimeZone(tz);
      if (!canonical) ctx.addIssue({ code: 'custom', message: `Unknown time zone "${tz}"` });
      return canonical ?? tz;
    }),
  })
  .refine((r) => !r.weekdays || (r.unit === 'week' && r.from === 'schedule'), {
    message: 'weekdays only apply to weekly schedules',
    path: ['weekdays'],
  });

// --- Wall-clock arithmetic in a time zone -------------------------------------------------------
//
// Dates are handled as "day numbers" (days since 1970-01-01 on the civil calendar) plus a time of
// day, and only converted to instants at the end. That keeps "every Sunday at 09:00" at 09:00 local
// time no matter what DST does in between.

const DAY_MS = 86_400_000;
const DEFAULT_HOUR = 9;

interface Civil {
  y: number;
  /** 1-12 */
  m: number;
  d: number;
  h: number;
  mi: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(tz, f);
  }
  return f;
}

function wallClock(ms: number, tz: string): Civil & { s: number } {
  const parts = formatter(tz).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)!.value);
  return {
    y: get('year'),
    m: get('month'),
    d: get('day'),
    h: get('hour'),
    mi: get('minute'),
    s: get('second'),
  };
}

/** Offset of `tz` from UTC at an instant, in ms. */
function offsetAt(ms: number, tz: string): number {
  const c = wallClock(ms, tz);
  return Date.UTC(c.y, c.m - 1, c.d, c.h, c.mi, c.s) - Math.floor(ms / 1000) * 1000;
}

/** The instant of a wall-clock time in `tz`. Times skipped by DST land just after the gap. */
function instant(c: Civil, tz: string): number {
  const wall = Date.UTC(c.y, c.m - 1, c.d, c.h, c.mi);
  const first = offsetAt(wall, tz);
  const second = offsetAt(wall - first, tz);
  return wall - second;
}

const dayNumber = (c: { y: number; m: number; d: number }) => Date.UTC(c.y, c.m - 1, c.d) / DAY_MS;

function fromDayNumber(n: number) {
  const date = new Date(n * DAY_MS);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

const weekday = (n: number) => new Date(n * DAY_MS).getUTCDay();
/** Day number of the Monday starting the week that contains day `n`. */
const weekStart = (n: number) => n - ((weekday(n) + 6) % 7);

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Add months, keeping the day of the month where possible (Jan 31 + 1 month = Feb 28). */
function addMonths(c: Civil, months: number): Civil {
  const total = c.y * 12 + (c.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return { ...c, y, m, d: Math.min(c.d, daysInMonth(y, m)) };
}

// --- Occurrences --------------------------------------------------------------------------------

/**
 * The first occurrence of a fixed schedule strictly after `after`. The series starts at `start`,
 * whose wall-clock time of day every occurrence keeps. Month and year schedules always count from
 * `start`, so a todo due on the 31st comes back to the 31st after a short month.
 */
export function nextScheduled(repeat: Repeat, start: Date, after: Date): Date {
  const { tz, interval, unit } = repeat;
  const s = wallClock(start.getTime(), tz);
  const afterMs = after.getTime();
  const startDay = dayNumber(s);
  const afterDay = dayNumber(wallClock(afterMs, tz));
  const at = (day: number) => instant({ ...s, ...fromDayNumber(day) }, tz);

  if (unit === 'week' && repeat.weekdays) {
    const firstWeek = weekStart(startDay);
    const days = repeat.weekdays;
    // A matching day always comes up within one full cycle.
    for (let day = Math.max(startDay, afterDay); ; day++) {
      const weeks = (weekStart(day) - firstWeek) / 7;
      if (weeks % interval !== 0 || !days.includes(weekday(day))) continue;
      const t = at(day);
      if (t > afterMs) return new Date(t);
    }
  }

  if (unit === 'day' || unit === 'week') {
    const step = interval * (unit === 'week' ? 7 : 1);
    for (let k = Math.max(0, Math.floor((afterDay - startDay) / step)); ; k++) {
      const t = at(startDay + k * step);
      if (t > afterMs) return new Date(t);
    }
  }

  const step = interval * (unit === 'year' ? 12 : 1);
  const a = wallClock(afterMs, tz);
  const monthsBetween = (a.y - s.y) * 12 + (a.m - s.m);
  for (let k = Math.max(0, Math.floor(monthsBetween / step)); ; k++) {
    const t = instant(addMonths(s, k * step), tz);
    if (t > afterMs) return new Date(t);
  }
}

/** For `completion` schedules: `interval` units after the completion day, at the due time of day. */
export function nextAfterCompletion(repeat: Repeat, due: Date, completed: Date): Date {
  const { tz, interval, unit } = repeat;
  const time = wallClock(due.getTime(), tz);
  const base: Civil = { ...wallClock(completed.getTime(), tz), h: time.h, mi: time.mi };
  if (unit === 'day' || unit === 'week') {
    const days = interval * (unit === 'week' ? 7 : 1);
    return new Date(instant({ ...base, ...fromDayNumber(dayNumber(base) + days) }, tz));
  }
  return new Date(instant(addMonths(base, interval * (unit === 'year' ? 12 : 1)), tz));
}

/**
 * The due date after completing (or skipping) a repeating todo at `now`. Fixed schedules skip any
 * occurrences already missed rather than piling them up.
 */
export function nextDue(repeat: Repeat, start: Date, due: Date, now: Date): Date {
  return repeat.from === 'completion'
    ? nextAfterCompletion(repeat, due, now)
    : nextScheduled(repeat, start, new Date(Math.max(due.getTime(), now.getTime())));
}

/** A due date for a repeating todo created without one: the next 09:00 on a matching day. */
export function firstDue(repeat: Repeat, now: Date): Date {
  const today = dayNumber(wallClock(now.getTime(), repeat.tz));
  for (let day = today; ; day++) {
    if (repeat.weekdays && !repeat.weekdays.includes(weekday(day))) continue;
    const t = instant({ ...fromDayNumber(day), h: DEFAULT_HOUR, mi: 0 }, repeat.tz);
    if (t > now.getTime()) return new Date(t);
  }
}

// --- Display ------------------------------------------------------------------------------------

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ADVERBS: Record<RepeatUnit, string> = {
  day: 'daily',
  week: 'weekly',
  month: 'monthly',
  year: 'yearly',
};

const plural = (n: number, unit: string) => (n === 1 ? `1 ${unit}` : `${n} ${unit}s`);

function formatWeekdays(days: number[]): string {
  if (days.join() === '1,2,3,4,5') return 'weekday';
  if (days.join() === '0,6') return 'weekend day';
  // Monday first.
  return [...days]
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
    .map((d) => DAY_NAMES[d])
    .join(', ');
}

/** e.g. "weekly", "every Sun", "every 2 weeks on Mon, Thu", "30 days after completion". */
export function describeRepeat(repeat: Repeat): string {
  const { unit, interval, weekdays } = repeat;
  if (repeat.from === 'completion') return `${plural(interval, unit)} after completion`;
  if (weekdays) {
    const days = formatWeekdays(weekdays);
    return interval === 1 ? `every ${days}` : `every ${interval} weeks on ${days}`;
  }
  return interval === 1 ? ADVERBS[unit] : `every ${plural(interval, unit)}`;
}
