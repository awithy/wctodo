import { describe, expect, it } from 'vitest';
import { parseWhen } from './when';

// Wednesday 2026-11-11 15:30 local time.
const now = new Date(2026, 10, 11, 15, 30);
const local = (...args: [number, number, number, number?, number?]) =>
  new Date(args[0], args[1] - 1, args[2], args[3] ?? 9, args[4] ?? 0).toISOString();

describe('parseWhen', () => {
  it('handles none', () => {
    expect(parseWhen('none', now)).toBeNull();
    expect(parseWhen('', now)).toBeNull();
  });

  it('parses dates, defaulting to 09:00 local', () => {
    expect(parseWhen('2026-11-20', now)).toBe(local(2026, 11, 20));
    expect(parseWhen('2026-11-20 14:30', now)).toBe(local(2026, 11, 20, 14, 30));
    expect(parseWhen('2026-11-20T08:05', now)).toBe(local(2026, 11, 20, 8, 5));
    expect(parseWhen('2026-11-20 17', now)).toBe(local(2026, 11, 20, 17));
  });

  it('parses keywords and weekdays', () => {
    expect(parseWhen('today', now)).toBe(local(2026, 11, 11));
    expect(parseWhen('today 17:00', now)).toBe(local(2026, 11, 11, 17));
    expect(parseWhen('Tomorrow', now)).toBe(local(2026, 11, 12));
    expect(parseWhen('fri 17:00', now)).toBe(local(2026, 11, 13, 17));
    expect(parseWhen('wednesday', now)).toBe(local(2026, 11, 18));
    expect(parseWhen('mon', now)).toBe(local(2026, 11, 16));
  });

  it('parses relative offsets', () => {
    expect(parseWhen('+30m', now)).toBe(new Date(now.getTime() + 30 * 60_000).toISOString());
    expect(parseWhen('+4h', now)).toBe(new Date(now.getTime() + 4 * 3_600_000).toISOString());
    expect(parseWhen('+1.5d', now)).toBe(new Date(now.getTime() + 36 * 3_600_000).toISOString());
  });

  it('parses full ISO timestamps', () => {
    expect(parseWhen('2026-11-20T09:00:00Z', now)).toBe('2026-11-20T09:00:00.000Z');
    expect(parseWhen('2026-11-20T09:00+10:00', now)).toBe('2026-11-19T23:00:00.000Z');
  });

  it('rejects garbage', () => {
    for (const bad of [
      'soon',
      '2026-02-30',
      '2026-11-20 25:00',
      'fr',
      '+3y',
      '14:00',
      'next week',
    ]) {
      expect(() => parseWhen(bad, now), bad).toThrow(/Invalid date/);
    }
  });
});
