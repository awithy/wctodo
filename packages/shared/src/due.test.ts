import { describe, expect, it } from 'vitest';
import { isOverdue, isRepeatingLater, overdueFirst, splitRepeatingLater } from './due';
import type { Repeat } from './repeat';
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
const weekly: Repeat = { unit: 'week', interval: 1, from: 'schedule', tz: 'UTC' };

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

describe('isRepeatingLater', () => {
  it('is true for a repeating todo due after its notification window', () => {
    expect(
      isRepeatingLater(todo(1, { dueAt: '2026-11-11T01:00:00Z', repeat: weekly }), now, 24),
    ).toBe(true);
  });

  it('is false once the repeating todo is due soon or overdue', () => {
    const soon = todo(1, { dueAt: '2026-11-10T23:00:00Z', repeat: weekly });
    expect(isRepeatingLater(soon, now, 24)).toBe(false);
    expect(isRepeatingLater({ ...soon, notifyBeforeHours: 12 }, now, 24)).toBe(true);
    expect(
      isRepeatingLater(todo(1, { dueAt: '2026-11-09T00:00:00Z', repeat: weekly }), now, 24),
    ).toBe(false);
  });

  it('is false for todos that do not repeat', () => {
    expect(isRepeatingLater(todo(1, { dueAt: '2026-12-01T00:00:00Z' }), now, 24)).toBe(false);
  });
});

describe('splitRepeatingLater', () => {
  it('puts repeating todos that are not due soon in their own list, soonest first', () => {
    const todos = [
      todo(1, { dueAt: '2026-11-20T00:00:00Z', repeat: weekly }),
      todo(2, { dueAt: '2026-12-01T00:00:00Z' }),
      todo(3, { dueAt: '2026-11-12T00:00:00Z', repeat: weekly }),
      todo(4, { dueAt: '2026-11-09T00:00:00Z', repeat: weekly }),
      todo(5, { dueAt: '2026-11-10T12:00:00Z', repeat: weekly }),
    ];
    const { current, later } = splitRepeatingLater(todos, now, 24);
    expect(current.map((t) => t.id)).toEqual([4, 2, 5]);
    expect(later.map((t) => t.id)).toEqual([3, 1]);
  });
});
