import { describe, expect, it } from 'vitest';
import {
  describeRepeat,
  firstDue,
  nextAfterCompletion,
  nextDue,
  nextScheduled,
  repeatSchema,
  type Repeat,
} from './repeat';

const SYD = 'Australia/Sydney';
const rule = (over: Partial<Repeat> = {}): Repeat => ({
  unit: 'week',
  interval: 1,
  from: 'schedule',
  tz: SYD,
  ...over,
});
const d = (iso: string) => new Date(iso);
const iso = (date: Date) => date.toISOString();

// Sunday 2026-11-15 09:00 in Sydney (AEDT, +11).
const sunday = d('2026-11-14T22:00:00Z');

describe('nextScheduled', () => {
  it('repeats weekly on the same weekday and time', () => {
    expect(iso(nextScheduled(rule(), sunday, sunday))).toBe('2026-11-21T22:00:00.000Z');
  });

  it('skips occurrences that have already passed', () => {
    const after = d('2026-12-01T00:00:00Z');
    expect(iso(nextScheduled(rule(), sunday, after))).toBe('2026-12-05T22:00:00.000Z');
  });

  it('keeps the local time across a DST change', () => {
    // Sunday 2026-09-27 09:00 AEST (+10); DST starts 2026-10-04.
    const start = d('2026-09-26T23:00:00Z');
    expect(iso(nextScheduled(rule(), start, start))).toBe('2026-10-03T22:00:00.000Z');
  });

  it('handles several weekdays, with an interval counted in Monday-start weeks', () => {
    const mon = d('2026-11-15T22:00:00Z'); // Monday 2026-11-16 09:00
    const r = rule({ weekdays: [1, 4] });
    expect(iso(nextScheduled(r, mon, mon))).toBe('2026-11-18T22:00:00.000Z'); // Thu 19th
    const fortnightly = rule({ interval: 2, weekdays: [1, 5] });
    expect(iso(nextScheduled(fortnightly, mon, mon))).toBe('2026-11-19T22:00:00.000Z'); // Fri 20th
    expect(iso(nextScheduled(fortnightly, mon, d('2026-11-19T23:00:00Z')))).toBe(
      '2026-11-29T22:00:00.000Z', // Mon 30th, skipping the week of the 23rd
    );
  });

  it('repeats every N days and weeks', () => {
    expect(iso(nextScheduled(rule({ unit: 'day', interval: 3 }), sunday, sunday))).toBe(
      '2026-11-17T22:00:00.000Z',
    );
    const sat = d('2026-11-13T22:00:00Z'); // Saturday 14th
    const every2 = rule({ interval: 2, weekdays: [6] });
    expect(iso(nextScheduled(every2, sat, d('2026-11-21T00:00:00Z')))).toBe(
      '2026-11-27T22:00:00.000Z', // Sat 28th
    );
  });

  it('clamps short months but comes back to the original day', () => {
    const r = rule({ unit: 'month', tz: 'UTC' });
    const jan31 = d('2026-01-31T09:00:00Z');
    expect(iso(nextScheduled(r, jan31, jan31))).toBe('2026-02-28T09:00:00.000Z');
    expect(iso(nextScheduled(r, jan31, d('2026-02-28T09:00:00Z')))).toBe(
      '2026-03-31T09:00:00.000Z',
    );
    const leap = d('2028-02-29T09:00:00Z');
    const yearly = rule({ unit: 'year', tz: 'UTC' });
    expect(iso(nextScheduled(yearly, leap, leap))).toBe('2029-02-28T09:00:00.000Z');
    expect(iso(nextScheduled(yearly, leap, d('2031-03-01T00:00:00Z')))).toBe(
      '2032-02-29T09:00:00.000Z',
    );
  });

  it('moves times skipped by DST to just after the gap', () => {
    // London skips 01:00-02:00 on 2027-03-28.
    const r = rule({ unit: 'day', tz: 'Europe/London' });
    const start = d('2027-03-27T01:30:00Z'); // 01:30 GMT
    const gap = nextScheduled(r, start, start);
    expect(iso(gap)).toBe('2027-03-28T01:30:00.000Z'); // 02:30 BST
    expect(iso(nextScheduled(r, start, gap))).toBe('2027-03-29T00:30:00.000Z'); // 01:30 BST
  });
});

describe('nextAfterCompletion', () => {
  const r = rule({ unit: 'day', interval: 3, from: 'completion' });

  it('counts from the completion day, at the due time of day', () => {
    const due = d('2026-11-10T22:00:00Z'); // Wed 11th 09:00
    const done = d('2026-11-13T09:00:00Z'); // Fri 13th 20:00
    expect(iso(nextAfterCompletion(r, due, done))).toBe('2026-11-15T22:00:00.000Z'); // Mon 16th
    expect(iso(nextDue(r, due, due, done))).toBe('2026-11-15T22:00:00.000Z');
  });

  it('clamps months', () => {
    const monthly = rule({ unit: 'month', from: 'completion', tz: 'UTC' });
    expect(
      iso(nextAfterCompletion(monthly, d('2026-01-20T09:00:00Z'), d('2026-01-31T18:00:00Z'))),
    ).toBe('2026-02-28T09:00:00.000Z');
  });
});

describe('nextDue', () => {
  it('moves an early completion past the current due date', () => {
    const saturday = d('2026-11-14T03:00:00Z');
    expect(iso(nextDue(rule(), sunday, sunday, saturday))).toBe('2026-11-21T22:00:00.000Z');
  });

  it('moves a late completion to the next occurrence after now', () => {
    const tuesday = d('2026-11-17T00:00:00Z');
    expect(iso(nextDue(rule(), sunday, sunday, tuesday))).toBe('2026-11-21T22:00:00.000Z');
  });
});

describe('firstDue', () => {
  const wed = d('2026-11-11T04:30:00Z'); // Wed 11th 15:30

  it('picks the next 09:00 on a matching day', () => {
    expect(iso(firstDue(rule({ weekdays: [0] }), wed))).toBe('2026-11-14T22:00:00.000Z');
    expect(iso(firstDue(rule({ unit: 'day' }), wed))).toBe('2026-11-11T22:00:00.000Z');
    const early = d('2026-11-10T20:00:00Z'); // Wed 11th 07:00
    expect(iso(firstDue(rule({ unit: 'day' }), early))).toBe('2026-11-10T22:00:00.000Z');
  });
});

describe('repeatSchema', () => {
  it('applies defaults and normalises', () => {
    expect(repeatSchema.parse({ unit: 'week', weekdays: [4, 1, 4], tz: 'utc' })).toEqual({
      unit: 'week',
      interval: 1,
      weekdays: [1, 4],
      from: 'schedule',
      tz: 'UTC',
    });
  });

  it('rejects invalid rules', () => {
    expect(() => repeatSchema.parse({ unit: 'week', tz: 'Mars/Olympus' })).toThrow(/time zone/);
    expect(() => repeatSchema.parse({ unit: 'month', weekdays: [1], tz: SYD })).toThrow(/weekly/);
    expect(() =>
      repeatSchema.parse({ unit: 'week', weekdays: [1], from: 'completion', tz: SYD }),
    ).toThrow(/weekly/);
    expect(() => repeatSchema.parse({ unit: 'week', interval: 0, tz: SYD })).toThrow();
    expect(() => repeatSchema.parse({ unit: 'week', tz: SYD, extra: 1 })).toThrow();
  });
});

describe('describeRepeat', () => {
  it('describes rules', () => {
    expect(describeRepeat(rule())).toBe('weekly');
    expect(describeRepeat(rule({ unit: 'day', interval: 3 }))).toBe('every 3 days');
    expect(describeRepeat(rule({ weekdays: [0] }))).toBe('every Sun');
    expect(describeRepeat(rule({ weekdays: [0, 4, 1] }))).toBe('every Mon, Thu, Sun');
    expect(describeRepeat(rule({ weekdays: [1, 2, 3, 4, 5] }))).toBe('every weekday');
    expect(describeRepeat(rule({ interval: 2, weekdays: [6] }))).toBe('every 2 weeks on Sat');
    expect(describeRepeat(rule({ unit: 'month', interval: 1, from: 'completion' }))).toBe(
      '1 month after completion',
    );
  });
});
