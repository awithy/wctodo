import { readFileSync } from 'node:fs';
import type {
  CreateTodoInput,
  ServerSettings,
  Todo,
  TodoStatus,
  UpdateTodoInput,
} from '@wctodo/shared';
import { Agent, fetch } from 'undici';
import type { CliConfig } from './config';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function readPem(path: string, what: string): Buffer {
  try {
    return readFileSync(path);
  } catch (err) {
    throw new Error(`Could not read ${what} ${path}: ${(err as Error).message}`, { cause: err });
  }
}

export function createClient(config: CliConfig) {
  // With a client cert configured, every request uses mTLS. Without one, plain HTTP (or server-only
  // TLS) is used, which is what local development against 127.0.0.1 needs.
  const dispatcher = config.cert
    ? new Agent({
        connect: {
          cert: readPem(config.cert, 'client certificate'),
          key: readPem(config.key!, 'client key'),
          ca: config.ca ? readPem(config.ca, 'CA bundle') : undefined,
        },
      })
    : config.ca
      ? new Agent({ connect: { ca: readPem(config.ca, 'CA bundle') } })
      : undefined;

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res;
    try {
      res = await fetch(`${config.url}/api${path}`, {
        method,
        dispatcher,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      const cause = (err as { cause?: Error }).cause;
      throw new Error(
        `Could not reach ${config.url}: ${cause?.message ?? (err as Error).message}`,
        {
          cause: err,
        },
      );
    }
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { message?: string } | null;
      throw new ApiError(res.status, data?.message ?? `${res.status} ${res.statusText}`);
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  return {
    settings: () => request<ServerSettings>('GET', '/settings'),
    list: (status: TodoStatus) => request<Todo[]>('GET', `/todos?status=${status}`),
    get: (id: number) => request<Todo>('GET', `/todos/${id}`),
    create: (input: CreateTodoInput) => request<Todo>('POST', '/todos', input),
    update: (id: number, input: UpdateTodoInput) => request<Todo>('PATCH', `/todos/${id}`, input),
    remove: (id: number) => request<void>('DELETE', `/todos/${id}`),
    complete: (id: number) => request<Todo>('POST', `/todos/${id}/complete`),
    reopen: (id: number) => request<Todo>('POST', `/todos/${id}/reopen`),
    skip: (id: number) => request<Todo>('POST', `/todos/${id}/skip`),
    move: (id: number, position: number) =>
      request<Todo>('POST', `/todos/${id}/move`, { position }),
    testNotification: () => request<{ ok: true }>('POST', '/notifications/test'),
  };
}

export type Client = ReturnType<typeof createClient>;
