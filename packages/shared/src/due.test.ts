import { describe, expect, it } from 'vitest';
import { isOverdue, overdueFirst } from './due';
import type { Todo } from './todo';

const now = new Date('2026-11-10T00:00:00Z');
const todo = (id: number, over: Partial<Todo> = {}): Todo => ({
  id,
  title: `Todo ${id}`,
  detail: null,
  dueAt: null,
  priority: 'medium',
  position: id,
  notifyBeforeHours: null,
  notifyEveryHours: null,
  repeat: null,
  completedAt: null,
  lastNotifiedAt: null,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  ...over,
});

describe('isOverdue', () => {
  it('is true once the due date has passed', () => {
    expect(isOverdue(todo(1, { dueAt: '2026-11-09T23:59:00Z' }), now)).toBe(true);
    expect(isOverdue(todo(1, { dueAt: '2026-11-10T00:00:00Z' }), now)).toBe(true);
    expect(isOverdue(todo(1, { dueAt: '2026-11-10T00:01:00Z' }), now)).toBe(false);
  });

  it('is false without a due date or once completed', () => {
    expect(isOverdue(todo(1), now)).toBe(false);
    expect(
      isOverdue(
        todo(1, { dueAt: '2026-11-01T00:00:00Z', completedAt: '2026-11-02T00:00:00Z' }),
        now,
      ),
    ).toBe(false);
  });
});

describe('overdueFirst', () => {
  it('moves overdue todos to the front, keeping the order within each group', () => {
    const todos = [
      todo(1, { dueAt: '2026-11-12T00:00:00Z' }),
      todo(2, { dueAt: '2026-11-09T00:00:00Z' }),
      todo(3),
      todo(4, { dueAt: '2026-11-01T00:00:00Z' }),
    ];
    expect(overdueFirst(todos, now).map((t) => t.id)).toEqual([2, 4, 1, 3]);
  });
});
