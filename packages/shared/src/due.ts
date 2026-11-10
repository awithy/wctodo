import type { Todo } from './todo';

export type DueState = 'none' | 'upcoming' | 'due-soon' | 'overdue';

const HOUR_MS = 60 * 60 * 1000;

export function effectiveNotifyBeforeHours(todo: Todo, defaultHours: number): number {
  return todo.notifyBeforeHours ?? defaultHours;
}

export function effectiveNotifyEveryHours(todo: Todo, defaultHours: number): number {
  return todo.notifyEveryHours ?? defaultHours;
}

/** Classify a todo relative to its due date and its notification window. */
export function getDueState(todo: Todo, now: Date, defaultBeforeHours: number): DueState {
  if (todo.completedAt || !todo.dueAt) return 'none';
  const due = Date.parse(todo.dueAt);
  if (now.getTime() >= due) return 'overdue';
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
