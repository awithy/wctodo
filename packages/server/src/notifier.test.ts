import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from './db';
import { buildMessage, notificationDue, Notifier } from './notifier';
import type { NtfyMessage } from './ntfy';
import { TodoRepo, type TodoRecord } from './repo';

const H = 60 * 60 * 1000;
const defaults = { notifyBeforeHours: 24, notifyEveryHours: 4 };
const due = new Date('2026-11-10T12:00:00Z');
const at = (hoursFromDue: number) => new Date(due.getTime() + hoursFromDue * H);

const todo = (over: Partial<TodoRecord> = {}): TodoRecord => ({
  id: 1,
  title: 'Pay rent',
  detail: null,
  dueAt: due.toISOString(),
  priority: 'medium',
  position: 1,
  notifyBeforeHours: null,
  notifyEveryHours: null,
  repeat: null,
  repeatStart: null,
  completedAt: null,
  lastNotifiedAt: null,
  lastNotifiedState: null,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  ...over,
});

describe('notificationDue', () => {
  it('ignores todos outside the window, without due dates, or completed', () => {
    expect(notificationDue(todo(), at(-25), defaults)).toBeNull();
    expect(notificationDue(todo({ dueAt: null }), at(0), defaults)).toBeNull();
    expect(
      notificationDue(todo({ completedAt: at(-1).toISOString() }), at(1), defaults),
    ).toBeNull();
  });

  it('notifies on entering the window and when becoming overdue', () => {
    expect(notificationDue(todo(), at(-23), defaults)).toBe('due-soon');
    const notified = todo({ lastNotifiedAt: at(-23).toISOString(), lastNotifiedState: 'due-soon' });
    expect(notificationDue(notified, at(-22), defaults)).toBeNull();
    expect(notificationDue(notified, at(0), defaults)).toBe('overdue');
  });

  it('repeats every N hours', () => {
    const t = todo({ lastNotifiedAt: at(1).toISOString(), lastNotifiedState: 'overdue' });
    expect(notificationDue(t, at(4.9), defaults)).toBeNull();
    expect(notificationDue(t, at(5), defaults)).toBe('overdue');
    expect(notificationDue({ ...t, notifyEveryHours: 1 }, at(2), defaults)).toBe('overdue');
  });

  it('honours per-todo overrides and disabling', () => {
    expect(notificationDue(todo({ notifyBeforeHours: 2 }), at(-3), defaults)).toBeNull();
    expect(notificationDue(todo({ notifyBeforeHours: 2 }), at(-1), defaults)).toBe('due-soon');
    expect(notificationDue(todo({ notifyEveryHours: 0 }), at(1), defaults)).toBeNull();
    expect(notificationDue(todo(), at(1), { ...defaults, notifyEveryHours: 0 })).toBeNull();
  });
});

describe('buildMessage', () => {
  it('escalates priority when overdue and links to the todo', () => {
    const soon = buildMessage(
      todo({ priority: 'high' }),
      'due-soon',
      at(-2),
      'https://todo.example',
    );
    expect(soon).toMatchObject({ title: 'Due soon: Pay rent', priority: 4, tags: ['alarm_clock'] });
    expect(soon.click).toBe('https://todo.example/?todo=1');
    const late = buildMessage(todo({ priority: 'critical' }), 'overdue', at(2));
    expect(late).toMatchObject({ title: 'Overdue: Pay rent', priority: 5, click: undefined });
  });
});

describe('Notifier', () => {
  let repo: TodoRepo;
  let sent: NtfyMessage[];
  const log = { info: vi.fn(), error: vi.fn() };

  beforeEach(() => {
    repo = new TodoRepo(openDatabase(':memory:'));
    sent = [];
  });

  it('sends, records, and repeats notifications', async () => {
    const t = repo.create({ title: 'Pay rent', dueAt: due.toISOString() });
    repo.create({ title: 'Later', dueAt: at(100).toISOString() });
    repo.create({ title: 'No due date' });
    const notifier = new Notifier(repo, async (m) => void sent.push(m), { ...defaults, log });

    expect(await notifier.runOnce(at(-30))).toEqual([]);
    expect(await notifier.runOnce(at(-20))).toEqual([t.id]);
    expect(await notifier.runOnce(at(-19))).toEqual([]);
    expect(await notifier.runOnce(at(-16))).toEqual([t.id]);
    expect(await notifier.runOnce(at(0.1))).toEqual([t.id]);
    expect(sent.map((m) => m.title)).toEqual([
      'Due soon: Pay rent',
      'Due soon: Pay rent',
      'Overdue: Pay rent',
    ]);
    repo.complete(t.id);
    expect(await notifier.runOnce(at(10))).toEqual([]);
  });

  it('retries after a failed send', async () => {
    repo.create({ title: 'x', dueAt: due.toISOString() });
    let fail = true;
    const notifier = new Notifier(
      repo,
      async () => {
        if (fail) throw new Error('boom');
      },
      { ...defaults, log },
    );
    expect(await notifier.runOnce(at(1))).toEqual([]);
    expect(log.error).toHaveBeenCalled();
    fail = false;
    expect(await notifier.runOnce(at(1.02))).toHaveLength(1);
  });
});
