import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from './db';
import { TodoRepo } from './repo';

let repo: TodoRepo;
const titles = (status: 'open' | 'completed' = 'open') => repo.list(status).map((t) => t.title);

beforeEach(() => {
  repo = new TodoRepo(openDatabase(':memory:'));
});

describe('TodoRepo', () => {
  it('creates todos with defaults, appended in order', () => {
    const a = repo.create({ title: '  A  ' });
    repo.create({ title: 'B' });
    expect(a).toMatchObject({
      title: 'A',
      detail: null,
      dueAt: null,
      priority: 'medium',
      position: 1,
      completedAt: null,
    });
    expect(repo.list().map((t) => [t.title, t.position])).toEqual([
      ['A', 1],
      ['B', 2],
    ]);
  });

  it('normalises due dates to UTC and blank detail to null', () => {
    const t = repo.create({ title: 'x', dueAt: '2026-11-10T09:00:00+10:00', detail: '   ' });
    expect(t.dueAt).toBe('2026-11-09T23:00:00.000Z');
    expect(t.detail).toBeNull();
  });

  it('rejects invalid input', () => {
    expect(() => repo.create({ title: '' })).toThrow();
    expect(() => repo.create({ title: 'x', dueAt: 'tomorrow' })).toThrow();
    expect(() => repo.create({ title: 'x', priority: 'urgent' as never })).toThrow();
    const t = repo.create({ title: 'x' });
    expect(() => repo.update(t.id, { bogus: 1 } as never)).toThrow();
  });

  it('inserts at a requested position', () => {
    repo.create({ title: 'A' });
    repo.create({ title: 'B' });
    repo.create({ title: 'C', position: 1 });
    repo.create({ title: 'D', position: 99 });
    expect(titles()).toEqual(['C', 'A', 'B', 'D']);
  });

  it('moves todos and clamps the position', () => {
    const [a, , c] = ['A', 'B', 'C'].map((title) => repo.create({ title }));
    repo.move(c!.id, 1);
    expect(titles()).toEqual(['C', 'A', 'B']);
    repo.move(c!.id, 50);
    expect(titles()).toEqual(['A', 'B', 'C']);
    repo.move(a!.id, 2);
    expect(titles()).toEqual(['B', 'A', 'C']);
    expect(repo.list().map((t) => t.position)).toEqual([1, 2, 3]);
  });

  it('completes, compacts positions, and reopens at the end', () => {
    const [a] = ['A', 'B', 'C'].map((title) => repo.create({ title }));
    repo.complete(a!.id);
    expect(repo.list().map((t) => [t.title, t.position])).toEqual([
      ['B', 1],
      ['C', 2],
    ]);
    expect(titles('completed')).toEqual(['A']);
    expect(() => repo.move(a!.id, 1)).toThrow(/Completed/);
    repo.reopen(a!.id);
    expect(titles()).toEqual(['B', 'C', 'A']);
    expect(repo.get(a!.id).completedAt).toBeNull();
  });

  it('updates fields and resets notification state when the due date changes', () => {
    const t = repo.create({ title: 'x', dueAt: '2026-11-10T00:00:00Z' });
    repo.markNotified(t.id, 'due-soon', new Date());
    repo.update(t.id, { priority: 'high' });
    expect(repo.get(t.id).lastNotifiedAt).not.toBeNull();
    const updated = repo.update(t.id, { dueAt: '2026-11-11T00:00:00Z', detail: 'more' });
    expect(updated).toMatchObject({ priority: 'high', detail: 'more', lastNotifiedAt: null });
    expect(repo.update(t.id, { dueAt: null }).dueAt).toBeNull();
  });

  it('deletes and compacts', () => {
    const [, b] = ['A', 'B', 'C'].map((title) => repo.create({ title }));
    repo.delete(b!.id);
    expect(repo.list().map((t) => [t.title, t.position])).toEqual([
      ['A', 1],
      ['C', 2],
    ]);
    expect(() => repo.delete(b!.id)).toThrow(/not found/);
  });
});

describe('TodoRepo repeating todos', () => {
  const SYD = 'Australia/Sydney';
  const sundays = { unit: 'week' as const, weekdays: [0], tz: SYD };
  let clock: Date;

  beforeEach(() => {
    clock = new Date('2026-11-11T04:30:00Z'); // Wed 11th 15:30 in Sydney
    repo = new TodoRepo(openDatabase(':memory:'), () => clock);
  });

  it('picks a first due date from the rule when none is given', () => {
    const t = repo.create({ title: 'Trash', repeat: sundays });
    expect(t.dueAt).toBe('2026-11-14T22:00:00.000Z'); // Sun 15th 09:00
    expect(t.repeat).toEqual({
      unit: 'week',
      interval: 1,
      weekdays: [0],
      from: 'schedule',
      tz: SYD,
    });
  });

  it('reschedules the same open todo without creating a completed copy', () => {
    const t = repo.create({ title: 'Trash', repeat: sundays, priority: 'high', detail: 'bins' });
    repo.create({ title: 'Other' });
    repo.markNotified(t.id, 'overdue', clock);
    clock = new Date('2026-11-15T08:00:00Z'); // Sun 19:00, done on the day
    const next = repo.complete(t.id);
    expect(next).toMatchObject({
      id: t.id,
      detail: t.detail,
      priority: t.priority,
      repeat: t.repeat,
      completedAt: null,
      dueAt: '2026-11-21T22:00:00.000Z',
      lastNotifiedAt: null,
      lastNotifiedState: null,
      position: 2,
    });
    expect(titles()).toEqual(['Other', 'Trash']);
    expect(repo.list('completed')).toEqual([]);
    expect(repo.listWithDueDate()).toEqual([next]);
  });

  it('restarts a completion-based interval from the day it was done', () => {
    const t = repo.create({
      title: 'Change filter',
      dueAt: '2026-11-03T22:00:00Z', // Wed 4th 09:00 in Sydney, a week before completion
      repeat: { unit: 'day', interval: 30, from: 'completion', tz: SYD },
    });
    expect(repo.complete(t.id)).toMatchObject({
      id: t.id,
      repeat: t.repeat,
      completedAt: null,
      dueAt: '2026-12-10T22:00:00.000Z', // Fri 11th 09:00 in Sydney
    });
    expect(repo.list('completed')).toEqual([]);
  });

  it('also advances repeating todos when skipped', () => {
    const t = repo.create({ title: 'Trash', repeat: sundays });
    expect(repo.skip(t.id).dueAt).toBe('2026-11-21T22:00:00.000Z');
    expect(repo.list('completed')).toEqual([]);
    const plain = repo.create({ title: 'x' });
    expect(() => repo.skip(plain.id)).toThrow(/repeating/);
  });

  it('counts monthly schedules from the series start, not the clamped date', () => {
    const r = { unit: 'month', tz: 'UTC' } as const;
    clock = new Date('2026-01-31T10:00:00Z');
    const t = repo.create({ title: 'Rent', dueAt: '2026-01-31T09:00:00Z', repeat: r });
    expect(repo.complete(t.id).dueAt).toBe('2026-02-28T09:00:00.000Z');
    // Saving the same rule and due date again (as the web editor does) keeps the series start.
    repo.update(t.id, { repeat: r, dueAt: '2026-02-28T09:00:00.000Z' });
    clock = new Date('2026-02-28T10:00:00Z');
    expect(repo.complete(t.id).dueAt).toBe('2026-03-31T09:00:00.000Z');
    // A new due date restarts the series from it.
    repo.update(t.id, { dueAt: '2026-04-15T09:00:00Z' });
    expect(repo.skip(t.id).dueAt).toBe('2026-05-15T09:00:00.000Z');
  });

  it('adds and removes rules on existing todos', () => {
    const t = repo.create({ title: 'Trash' });
    expect(repo.update(t.id, { repeat: sundays }).dueAt).toBe('2026-11-14T22:00:00.000Z');
    expect(() => repo.update(t.id, { dueAt: null })).toThrow(/needs a due date/);
    const plain = repo.update(t.id, { repeat: null });
    expect(plain).toMatchObject({ repeat: null, dueAt: '2026-11-14T22:00:00.000Z' });
    expect(repo.complete(t.id).completedAt).not.toBeNull();
    expect(repo.list('completed')).toHaveLength(1);
  });
});
