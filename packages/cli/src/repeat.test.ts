import { describe, expect, it } from 'vitest';
import { parseRepeat } from './repeat';

const tz = 'Australia/Sydney';
const parse = (s: string) => parseRepeat(s, tz);
const week = (weekdays?: number[], interval = 1) => ({
  unit: 'week',
  interval,
  from: 'schedule',
  tz,
  ...(weekdays && { weekdays }),
});

describe('parseRepeat', () => {
  it('handles none', () => {
    expect(parse('none')).toBeNull();
    expect(parse('')).toBeNull();
  });

  it('parses adverbs and units', () => {
    expect(parse('daily')).toEqual({ unit: 'day', interval: 1, from: 'schedule', tz });
    expect(parse('weekly')).toEqual(week());
    expect(parse('fortnightly')).toEqual(week(undefined, 2));
    expect(parse('Monthly')).toMatchObject({ unit: 'month', interval: 1 });
    expect(parse('yearly')).toMatchObject({ unit: 'year', interval: 1 });
    expect(parse('every day')).toMatchObject({ unit: 'day', interval: 1 });
    expect(parse('every 3 days')).toMatchObject({ unit: 'day', interval: 3 });
    expect(parse('every other week')).toEqual(week(undefined, 2));
    expect(parse('2 months')).toMatchObject({ unit: 'month', interval: 2 });
  });

  it('parses weekdays', () => {
    expect(parse('sun')).toEqual(week([0]));
    expect(parse('every Sunday')).toEqual(week([0]));
    expect(parse('sundays')).toEqual(week([0]));
    expect(parse('thu, mon')).toEqual(week([1, 4]));
    expect(parse('mon and tues')).toEqual(week([1, 2]));
    expect(parse('weekdays')).toEqual(week([1, 2, 3, 4, 5]));
    expect(parse('weekly on fri')).toEqual(week([5]));
    expect(parse('every 2 weeks on sat,sun')).toEqual(week([0, 6], 2));
  });

  it('parses completion-based rules', () => {
    expect(parse('every 30 days after done')).toEqual({
      unit: 'day',
      interval: 30,
      from: 'completion',
      tz,
    });
    expect(parse('monthly after completion')).toMatchObject({ unit: 'month', from: 'completion' });
  });

  it('rejects nonsense', () => {
    for (const s of ['sometimes', 'every 0 days', 'monthly on mon', 'su', 'sun after done']) {
      expect(() => parse(s), s).toThrow(/Invalid repeat/);
    }
  });

  it('defaults to the local time zone', () => {
    expect(parseRepeat('daily')!.tz).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
});
