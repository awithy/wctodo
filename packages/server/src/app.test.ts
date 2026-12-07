import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Todo } from '@wctodo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app';
import { openDatabase } from './db';
import { TodoRepo } from './repo';

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

const settings = { notifyBeforeHours: 24, notifyEveryHours: 4, notificationsEnabled: false };

beforeEach(async () => {
  app = await buildApp({ repo: new TodoRepo(openDatabase(':memory:')), settings, send: null });
});
afterEach(() => app.close());

const create = async (payload: object) => {
  const res = await app.inject({ method: 'POST', url: '/api/todos', payload });
  expect(res.statusCode).toBe(201);
  return res.json<Todo>();
};

describe('API', () => {
  it('runs the todo lifecycle', async () => {
    const a = await create({ title: 'A', priority: 'high', dueAt: '2026-12-01T10:00:00Z' });
    const b = await create({ title: 'B' });

    let res = await app.inject({ method: 'GET', url: '/api/todos' });
    expect(res.json<Todo[]>().map((t) => t.title)).toEqual(['A', 'B']);

    res = await app.inject({
      method: 'POST',
      url: `/api/todos/${b.id}/move`,
      payload: { position: 1 },
    });
    expect(res.json<Todo>().position).toBe(1);

    res = await app.inject({
      method: 'PATCH',
      url: `/api/todos/${a.id}`,
      payload: { detail: 'notes', dueAt: null },
    });
    expect(res.json<Todo>()).toMatchObject({ detail: 'notes', dueAt: null, priority: 'high' });

    res = await app.inject({ method: 'POST', url: `/api/todos/${a.id}/complete` });
    expect(res.json<Todo>().completedAt).not.toBeNull();

    res = await app.inject({ method: 'GET', url: '/api/todos?status=completed' });
    expect(res.json<Todo[]>().map((t) => t.id)).toEqual([a.id]);

    res = await app.inject({ method: 'POST', url: `/api/todos/${a.id}/reopen` });
    expect(res.json<Todo>().completedAt).toBeNull();

    res = await app.inject({ method: 'DELETE', url: `/api/todos/${a.id}` });
    expect(res.statusCode).toBe(204);
    res = await app.inject({ method: 'GET', url: `/api/todos/${a.id}` });
    expect(res.statusCode).toBe(404);
  });

  it('completes and skips repeating todos', async () => {
    const t = await create({
      title: 'Trash',
      dueAt: '2026-11-15T09:00:00+11:00',
      repeat: { unit: 'week', tz: 'Australia/Sydney' },
    });
    let res = await app.inject({ method: 'POST', url: `/api/todos/${t.id}/skip` });
    const skipped = res.json<Todo>();
    expect(skipped).toMatchObject({ id: t.id, completedAt: null });
    expect(Date.parse(skipped.dueAt!)).toBeGreaterThan(Date.now());
    expect(skipped).not.toHaveProperty('repeatStart');

    res = await app.inject({ method: 'POST', url: `/api/todos/${t.id}/complete` });
    expect(res.statusCode).toBe(200);
    const next = res.json<Todo>();
    expect(next).toMatchObject({ id: t.id, repeat: t.repeat, completedAt: null });
    expect(Date.parse(next.dueAt!)).toBeGreaterThan(Date.parse(skipped.dueAt!));
    res = await app.inject({ method: 'GET', url: '/api/todos?status=open' });
    expect(res.json<Todo[]>()).toEqual([next]);
    res = await app.inject({ method: 'GET', url: '/api/todos?status=completed' });
    expect(res.json<Todo[]>()).toEqual([]);

    res = await app.inject({
      method: 'PATCH',
      url: `/api/todos/${t.id}`,
      payload: { dueAt: null },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for invalid input', async () => {
    for (const [method, url, payload] of [
      ['POST', '/api/todos', { title: '' }],
      ['POST', '/api/todos', { title: 'x', priority: 'urgent' }],
      ['POST', '/api/todos', { title: 'x', repeat: { unit: 'week', tz: 'Nowhere/Land' } }],
      ['GET', '/api/todos?status=nope', undefined],
      ['GET', '/api/todos/abc', undefined],
    ] as const) {
      const res = await app.inject({ method, url, payload });
      expect(res.statusCode, `${method} ${url}`).toBe(400);
      expect(res.json()).toHaveProperty('message');
    }
  });

  it('exposes settings and rejects test notifications when unconfigured', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/settings' })).json()).toEqual(settings);
    const res = await app.inject({ method: 'POST', url: '/api/notifications/test' });
    expect(res.statusCode).toBe(409);
  });

  it('rejects test notifications during quiet hours and sends them during the day', async () => {
    const send = vi.fn(async () => {});
    const ntfyApp = await buildApp({
      repo: new TodoRepo(openDatabase(':memory:')),
      settings: { ...settings, notificationsEnabled: true },
      send,
    });
    const testNotification = () =>
      ntfyApp.inject({ method: 'POST', url: '/api/notifications/test' });

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-11-11T06:00:00Z'));
      const res = await testNotification();
      expect(res.statusCode).toBe(409);
      expect(res.json().message).toContain('Pacific time');
      expect(send).not.toHaveBeenCalled();

      vi.setSystemTime(new Date('2026-11-11T15:00:00Z'));
      expect((await testNotification()).json()).toEqual({ ok: true });
      expect(send).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
      await ntfyApp.close();
    }
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(res.statusCode).toBe(404);
  });
});

describe('web assets', () => {
  it('serves files, falls back to index.html for pages, and 404s missing assets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wctodo-web-'));
    writeFileSync(join(dir, 'index.html'), '<html>app</html>');
    const web = await buildApp({
      repo: new TodoRepo(openDatabase(':memory:')),
      settings,
      send: null,
      webDist: dir,
    });
    // Files added after startup are served too (e.g. a rebuild while running).
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log(1)');

    const get = (url: string) => web.inject({ method: 'GET', url });
    expect((await get('/')).body).toContain('app');
    expect((await get('/?todo=3')).body).toContain('app');
    expect((await get('/some/page')).body).toContain('app');
    expect((await get('/assets/app.js')).headers['content-type']).toMatch(/javascript/);
    expect((await get('/assets/missing.js')).statusCode).toBe(404);
    expect((await get('/api/nope')).statusCode).toBe(404);
    expect((await get('/api/nope')).json()).toHaveProperty('error', 'Not Found');
    await web.close();
  });
});
