const DEFAULT_HOUR = 9;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const UNIT_MS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };

/**
 * Parse a due date from the command line into an ISO timestamp, or null for "none".
 *
 * Accepts ISO timestamps, `YYYY-MM-DD[ HH:mm]`, `today`/`tomorrow`/weekday names with an optional
 * `HH:mm`, and relative offsets like `+30m`, `+4h`, `+3d`, `+1w`. Dates without a time default to
 * 09:00 local time.
 */
export function parseWhen(input: string, now = new Date()): string | null {
  const s = input.trim().toLowerCase();
  if (s === '' || s === 'none') return null;

  const rel = /^\+(\d+(?:\.\d+)?)([mhdw])$/.exec(s);
  if (rel) return new Date(now.getTime() + Number(rel[1]) * UNIT_MS[rel[2]!]!).toISOString();

  // A day, optionally followed by a time: "2026-11-20 14:30", "2026-11-20T14:30", "fri 17:00".
  const parts = /^(\S+?)(?:[ t](\d{1,2}(?::\d{2})?))?$/.exec(s);
  const day = parts ? parseDay(parts[1]!, now) : null;
  if (day) {
    const [h, m] = parts?.[2] ? parseTime(parts[2], input) : [DEFAULT_HOUR, 0];
    day.setHours(h, m, 0, 0);
    return day.toISOString();
  }

  // Fully specified timestamps, e.g. 2026-11-10T09:00:00Z or with an offset.
  if (/^\d{4}-\d{2}-\d{2}t\d{2}:\d{2}(:\d{2}(\.\d+)?)?(z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const d = new Date(input.trim());
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  throw invalid(input);
}

function parseDay(s: string, now: Date): Date | null {
  const d = new Date(now);
  if (s === 'today') return d;
  if (s === 'tomorrow') {
    d.setDate(d.getDate() + 1);
    return d;
  }
  const weekday = s.length >= 3 ? WEEKDAYS.findIndex((w) => w.startsWith(s)) : -1;
  if (weekday >= 0) {
    // Next occurrence, never today.
    d.setDate(d.getDate() + (((weekday - d.getDay() + 6) % 7) + 1));
    return d;
  }
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (ymd) {
    const [, y, mo, da] = ymd.map(Number);
    const date = new Date(y!, mo! - 1, da!);
    if (date.getMonth() !== mo! - 1 || date.getDate() !== da) return null;
    return date;
  }
  return null;
}

function parseTime(s: string, input: string): [number, number] {
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(s);
  if (!m) throw invalid(input);
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) throw invalid(input);
  return [h, min];
}

const invalid = (input: string) =>
  new Error(
    `Invalid date "${input}". Try 2026-11-20, "2026-11-20 14:30", tomorrow, "fri 17:00", +3d, +4h or none.`,
  );
