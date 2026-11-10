import type { Repeat, RepeatUnit } from '@wctodo/shared';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const ADVERBS: Record<string, string> = {
  daily: '1 day',
  weekly: '1 week',
  fortnightly: '2 weeks',
  monthly: '1 month',
  yearly: '1 year',
  annually: '1 year',
};
const DAY_GROUPS: Record<string, number[]> = {
  weekdays: [1, 2, 3, 4, 5],
  weekday: [1, 2, 3, 4, 5],
  weekends: [0, 6],
  weekend: [0, 6],
};

export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Parse a repeat rule from the command line, or null for "none".
 *
 * Accepts `daily`, `weekly`, `fortnightly`, `monthly`, `yearly`, weekday lists (`sun`,
 * `mon,thu`, `weekdays`), `every N days|weeks|months|years` with an optional `on <weekdays>` for
 * weeks, and an `after done` suffix to count from completion instead of the due date.
 */
export function parseRepeat(input: string, tz = localTimeZone()): Repeat | null {
  let s = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (s === '' || s === 'none') return null;

  let from: Repeat['from'] = 'schedule';
  const after = / after (done|completion|completed|completing)$/.exec(s);
  if (after) {
    from = 'completion';
    s = s.slice(0, after.index);
  }
  s = s
    .replace(/^every /, '')
    .replace(/^other /, '2 ')
    .replace(/^[a-z]+/, (w) => ADVERBS[w] ?? w);

  const weekdays = parseDays(s);
  if (weekdays) return finish({ unit: 'week', interval: 1, weekdays, from, tz }, input);

  const m = /^(?:(\d+) ?)?(day|week|month|year)s?(?: on (.+))?$/.exec(s);
  if (!m) throw invalid(input);
  const unit = m[2] as RepeatUnit;
  const rule: Repeat = { unit, interval: m[1] ? Number(m[1]) : 1, from, tz };
  if (m[3]) {
    const days = parseDays(m[3]);
    if (!days || unit !== 'week') throw invalid(input);
    rule.weekdays = days;
  }
  return finish(rule, input);
}

function finish(rule: Repeat, input: string): Repeat {
  if (rule.interval < 1 || rule.interval > 999) throw invalid(input);
  if (rule.weekdays && rule.from === 'completion') {
    throw new Error(`Invalid repeat "${input}": weekdays can't be combined with "after done".`);
  }
  return rule;
}

/** "sun", "mon,thu", "mon and fri", "weekdays" -> sorted day numbers, or null. */
function parseDays(s: string): number[] | null {
  const days = new Set<number>();
  for (const word of s.split(/[ ,]+/).filter((w) => w && w !== 'and')) {
    const group = DAY_GROUPS[word];
    if (group) {
      group.forEach((d) => days.add(d));
      continue;
    }
    // "tue", "tues", "tuesday", "tuesdays".
    const day = word.replace(/(day)s$/, '$1');
    const index = day.length >= 3 ? WEEKDAYS.findIndex((w) => w.startsWith(day)) : -1;
    if (index < 0) return null;
    days.add(index);
  }
  return days.size ? [...days].sort((a, b) => a - b) : null;
}

const invalid = (input: string) =>
  new Error(
    `Invalid repeat "${input}". Try daily, weekly, monthly, sun, "mon,thu", weekdays, ` +
      `"every 2 weeks", "every 2 weeks on sat", "every 30 days after done" or none.`,
  );
