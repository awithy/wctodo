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
