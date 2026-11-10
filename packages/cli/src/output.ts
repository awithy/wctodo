import { styleText } from 'node:util';
import {
  describeRepeat,
  effectiveNotifyBeforeHours,
  effectiveNotifyEveryHours,
  formatRelative,
  getDueState,
  type DueState,
  type Priority,
  type ServerSettings,
  type Todo,
} from '@wctodo/shared';

type Style = Parameters<typeof styleText>[0];
const style = (format: Style, text: string) => styleText(format, text);

const PRIORITY_STYLE: Record<Priority, Style> = {
  critical: ['bold', 'red'],
  high: 'red',
  medium: 'blue',
  low: 'gray',
};
const DUE_STYLE: Record<DueState, Style> = {
  overdue: ['bold', 'red'],
  'due-soon': 'yellow',
  upcoming: 'reset',
  none: 'gray',
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

function dueText(todo: Todo, settings: ServerSettings, now: Date): string {
  if (!todo.dueAt) return '';
  const state = getDueState(todo, now, settings.notifyBeforeHours);
  return style(DUE_STYLE[state], `${formatDate(todo.dueAt)} (${formatRelative(todo.dueAt, now)})`);
}

// eslint-disable-next-line no-control-regex
const visibleLength = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '').length;
const pad = (s: string, width: number) => s + ' '.repeat(Math.max(0, width - visibleLength(s)));

export function formatTodoTable(todos: Todo[], settings: ServerSettings, now: Date): string {
  if (todos.length === 0) return style('gray', 'No todos.');
  const header = ['#', 'ID', 'PRIORITY', 'DUE', 'TITLE'];
  const rows = todos.map((t) => [
    t.completedAt ? style('green', '✓') : String(t.position),
    style('gray', String(t.id)),
    style(PRIORITY_STYLE[t.priority], t.priority),
    t.completedAt
      ? style('gray', `done ${formatRelative(t.completedAt, now)}`)
      : dueText(t, settings, now),
    (t.completedAt ? style('strikethrough', t.title) : t.title) +
      (t.repeat ? style('cyan', ' ↻') : '') +
      (t.detail ? style('gray', ' +') : ''),
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => visibleLength(r[i]!))));
  const line = (cells: string[]) =>
    cells.map((c, i) => (i === cells.length - 1 ? c : pad(c, widths[i]!))).join('  ');
  return [style('bold', line(header)), ...rows.map(line)].join('\n');
}

export function formatHeading(text: string): string {
  return style(['bold', 'cyan'], text);
}

export function formatTodoLine(todo: Todo): string {
  return `#${todo.id} ${todo.title}`;
}

/** ", next due Sun 22 Nov, 09:00" for a repeating todo that rolled forward. */
export function formatNextDue(todo: Todo): string {
  return todo.dueAt ? `, next due ${formatDate(todo.dueAt)}` : '';
}

export function formatTodoDetail(todo: Todo, settings: ServerSettings, now: Date): string {
  const before = effectiveNotifyBeforeHours(todo, settings.notifyBeforeHours);
  const every = effectiveNotifyEveryHours(todo, settings.notifyEveryHours);
  const dflt = (v: number | null) => (v === null ? style('gray', ' (default)') : '');
  const rows: [string, string][] = [
    ['ID', String(todo.id)],
    ['Title', style('bold', todo.title)],
    [
      'Status',
      todo.completedAt
        ? `completed ${formatDate(todo.completedAt)}`
        : `open, position ${todo.position}`,
    ],
    ['Priority', style(PRIORITY_STYLE[todo.priority], todo.priority)],
    ['Due', todo.dueAt ? dueText(todo, settings, now) : style('gray', 'none')],
    [
      'Repeats',
      todo.repeat
        ? `${describeRepeat(todo.repeat)}${style('gray', ` (${todo.repeat.tz})`)}`
        : style('gray', 'no'),
    ],
    [
      'Notify',
      every <= 0
        ? `off${dflt(todo.notifyEveryHours)}`
        : `from ${before}h before due${dflt(todo.notifyBeforeHours)}, every ${every}h${dflt(todo.notifyEveryHours)}`,
    ],
    ['Notified', todo.lastNotifiedAt ? formatDate(todo.lastNotifiedAt) : style('gray', 'never')],
    ['Created', formatDate(todo.createdAt)],
    ['Updated', formatDate(todo.updatedAt)],
  ];
  const out = rows.map(([k, v]) => `${style('gray', k.padEnd(9))} ${v}`);
  if (todo.detail) out.push('', todo.detail);
  return out.join('\n');
}
