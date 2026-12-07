import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import {
  moveTodoSchema,
  todoStatusSchema,
  type CreateTodoInput,
  type ServerSettings,
  type UpdateTodoInput,
} from '@wctodo/shared';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { z } from 'zod';
import { HttpError } from './errors';
import type { NotificationSender } from './ntfy';
import { isNotificationQuietHours } from './quiet-hours';
import { toTodo, type TodoRepo } from './repo';

export interface AppDeps {
  repo: TodoRepo;
  settings: ServerSettings;
  /** Null when ntfy isn't configured. */
  send: NotificationSender | null;
  webDist?: string;
  logger?: FastifyServerOptions['logger'];
}

const idParams = z.object({ id: z.coerce.number().int().positive() });
const listQuery = z.object({ status: todoStatusSchema.default('open') });

export async function buildApp({ repo, settings, send, webDist, logger = false }: AppDeps) {
  const app = Fastify({ logger });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof z.ZodError) {
      return reply.status(400).send({ error: 'Bad Request', message: z.prettifyError(err) });
    }
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({ error: err.name, message: err.message });
    }
    const statusCode = (err as { statusCode?: number }).statusCode;
    if (statusCode && statusCode < 500) {
      return reply
        .status(statusCode)
        .send({ error: 'Bad Request', message: (err as Error).message });
    }
    reply.log.error(err);
    return reply.status(500).send({ error: 'Internal Server Error', message: 'Unexpected error' });
  });

  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/settings', async () => settings);

  app.get('/api/todos', async (req) => {
    const { status } = listQuery.parse(req.query);
    return repo.list(status).map(toTodo);
  });

  // Create/update bodies are validated by the repo, which owns the schemas.
  app.post('/api/todos', async (req, reply) => {
    reply.status(201);
    return toTodo(repo.create(req.body as CreateTodoInput));
  });

  app.get('/api/todos/:id', async (req) => toTodo(repo.get(idParams.parse(req.params).id)));

  app.patch('/api/todos/:id', async (req) =>
    toTodo(repo.update(idParams.parse(req.params).id, req.body as UpdateTodoInput)),
  );

  app.delete('/api/todos/:id', async (req, reply) => {
    repo.delete(idParams.parse(req.params).id);
    return reply.status(204).send();
  });

  app.post('/api/todos/:id/complete', async (req) =>
    toTodo(repo.complete(idParams.parse(req.params).id)),
  );

  app.post('/api/todos/:id/reopen', async (req) =>
    toTodo(repo.reopen(idParams.parse(req.params).id)),
  );

  app.post('/api/todos/:id/skip', async (req) => toTodo(repo.skip(idParams.parse(req.params).id)));

  app.post('/api/todos/:id/move', async (req) => {
    const { id } = idParams.parse(req.params);
    const { position } = moveTodoSchema.parse(req.body);
    return toTodo(repo.move(id, position));
  });

  app.post('/api/notifications/test', async () => {
    if (!send) throw new HttpError(409, 'Notifications are not configured (set NTFY_TOPIC)');
    if (isNotificationQuietHours(new Date())) {
      throw new HttpError(409, 'Notifications are paused from 10 p.m. to 7 a.m. Pacific time');
    }
    await send({
      title: 'wctodo test notification',
      message: 'If you can read this, notifications are working.',
      priority: 3,
      tags: ['white_check_mark'],
    });
    return { ok: true };
  });

  const hasWeb = webDist && existsSync(join(webDist, 'index.html'));
  if (hasWeb) {
    await app.register(fastifyStatic, { root: webDist });
  }

  app.setNotFoundHandler((req, reply) => {
    // SPA fallback for page routes only; missing assets (anything with an extension) stay 404s.
    const path = req.url.split('?')[0]!;
    if (
      hasWeb &&
      req.method === 'GET' &&
      !path.startsWith('/api/') &&
      !/\.[a-z0-9]+$/i.test(path)
    ) {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send({ error: 'Not Found', message: `${req.method} ${req.url}` });
  });

  return app;
}
