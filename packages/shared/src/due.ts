import type { Todo } from './todo';

export type DueState = 'none' | 'upcoming' | 'due-soon' | 'overdue';

const HOUR_MS = 60 * 60 * 1000;

export function effectiveNotifyBeforeHours(todo: Todo, defaultHours: number): number {
  return todo.notifyBeforeHours ?? defaultHours;
}

export function effectiveNotifyEveryHours(todo: Todo, defaultHours: number): number {
  return todo.notifyEveryHours ?? defaultHours;
}

export function isOverdue(todo: Todo, now: Date): boolean {
  return !todo.completedAt && !!todo.dueAt && now.getTime() >= Date.parse(todo.dueAt);
}

/**
 * Move overdue todos to the front, keeping the existing order within each group. This only affects
 * display; positions are untouched.
 */
export function overdueFirst<T extends Todo>(todos: T[], now: Date): T[] {
  return [...todos.filter((t) => isOverdue(t, now)), ...todos.filter((t) => !isOverdue(t, now))];
}

/** Classify a todo relative to its due date and its notification window. */
export function getDueState(todo: Todo, now: Date, defaultBeforeHours: number): DueState {
  if (todo.completedAt || !todo.dueAt) return 'none';
  if (isOverdue(todo, now)) return 'overdue';
  const due = Date.parse(todo.dueAt);
  const windowStart = due - effectiveNotifyBeforeHours(todo, defaultBeforeHours) * HOUR_MS;
  return now.getTime() >= windowStart ? 'due-soon' : 'upcoming';
}

/** Human-friendly relative time, e.g. "in 3h", "2d ago". */
export function formatRelative(iso: string, now: Date): string {
  const diff = Date.parse(iso) - now.getTime();
  const abs = Math.abs(diff);
  const minutes = Math.round(abs / 60_000);
  let text: string;
  if (minutes < 1) return 'now';
  if (minutes < 60) text = `${minutes}m`;
  else if (minutes < 60 * 48) text = `${Math.round(minutes / 60)}h`;
  else text = `${Math.round(minutes / (60 * 24))}d`;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}
